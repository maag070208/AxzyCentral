import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "../db";
import { asyncHandler, HttpError } from "../errors";
import { dateOnly, fromDateOnly } from "../lib/recurrence";

/**
 * Facturas que se entregan a los clientes y sus pagos (puede haber varios por
 * factura). Es control de cobranza: no toca los cobros ni la licencia.
 */
export const invoicesRouter = Router();

const isRealDate = (ymd: string) => {
  const date = fromDateOnly(ymd);
  return !Number.isNaN(date.getTime()) && dateOnly(date) === ymd;
};
const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha AAAA-MM-DD").refine(isRealDate, "Fecha inválida");
const Money = z.number().positive().max(100_000_000).multipleOf(0.01);
const optionalText = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);

const InvoiceFields = z.object({
  folio: z.string().trim().min(1).max(40),
  concept: z.string().trim().min(2).max(200),
  total: Money,
  issuedAt: DateOnly,
  dueDate: DateOnly.nullish(),
  notes: optionalText(500),
});
const InvoiceInput = InvoiceFields.extend({ clientId: z.string().uuid() });
const InvoiceUpdate = InvoiceFields.partial().extend({ cancelled: z.boolean().optional() });
const PaymentInput = z.object({
  amount: Money,
  paidAt: DateOnly,
  method: z.string().trim().min(2).max(40),
  reference: optionalText(80),
});

const include = {
  client: { select: { name: true, product: { select: { name: true } } } },
  payments: { orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }] },
} satisfies Prisma.InvoiceInclude;
type InvoiceRow = Prisma.InvoiceGetPayload<{ include: typeof include }>;

const paidOf = (invoice: { payments: { amount: Prisma.Decimal }[] }) =>
  invoice.payments.reduce((sum, p) => sum.plus(p.amount), new Prisma.Decimal(0));

const invoiceView = (i: InvoiceRow) => {
  const paid = paidOf(i);
  const balance = i.total.minus(paid);
  return {
    id: i.id,
    clientId: i.clientId,
    clientName: i.client.name,
    productName: i.client.product.name,
    folio: i.folio,
    concept: i.concept,
    total: i.total.toFixed(2),
    paid: paid.toFixed(2),
    balance: i.cancelledAt ? "0.00" : balance.toFixed(2),
    status: i.cancelledAt ? "CANCELLED" : balance.lte(0) ? "PAID" : paid.gt(0) ? "PARTIAL" : "PENDING",
    issuedAt: dateOnly(i.issuedAt),
    dueDate: i.dueDate ? dateOnly(i.dueDate) : null,
    notes: i.notes,
    payments: i.payments.map((p) => ({
      id: p.id,
      amount: p.amount.toFixed(2),
      paidAt: dateOnly(p.paidAt),
      method: p.method,
      reference: p.reference,
    })),
  };
};

/** Bloquea la factura mientras se cambia: dos pagos a la vez no pueden pasarse del saldo. */
const lockInvoice = async (tx: Prisma.TransactionClient, id: string) => {
  await tx.$queryRaw`SELECT "id" FROM "invoices" WHERE "id" = ${id} FOR UPDATE`;
  const invoice = await tx.invoice.findUnique({ where: { id }, include });
  if (!invoice) throw new HttpError(404, "INVOICE_NOT_FOUND", "Factura no encontrada");
  return invoice;
};

const checkDates = (issuedAt: string, dueDate: string | null | undefined) => {
  if (dueDate && dueDate < issuedAt) {
    throw new HttpError(400, "DUE_BEFORE_ISSUED", "La fecha de vencimiento no puede ser anterior a la de emisión");
  }
};

/** El folio es lo único que se repite: se dice cuál es en vez del mensaje genérico. */
const folioTaken = (folio: string | undefined) => (err: unknown) => {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
    throw new HttpError(409, "FOLIO_EXISTS", `Ya registraste la factura ${folio}`);
  }
  throw err;
};

invoicesRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const invoices = await db.invoice.findMany({ include, orderBy: [{ issuedAt: "desc" }, { createdAt: "desc" }] });
    res.json(invoices.map(invoiceView));
  })
);

invoicesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const input = InvoiceInput.parse(req.body);
    checkDates(input.issuedAt, input.dueDate);
    if (!(await db.client.findUnique({ where: { id: input.clientId }, select: { id: true } }))) {
      throw new HttpError(404, "CLIENT_NOT_FOUND", "Cliente no encontrado");
    }
    const invoice = await db.invoice
      .create({
        data: {
          ...input,
          issuedAt: fromDateOnly(input.issuedAt),
          dueDate: input.dueDate ? fromDateOnly(input.dueDate) : null,
        },
        include,
      })
      .catch(folioTaken(input.folio));
    res.status(201).json(invoiceView(invoice));
  })
);

/** Corrige los datos o cancela/reactiva. El cliente no cambia. */
invoicesRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const { cancelled, issuedAt, dueDate, ...fields } = InvoiceUpdate.parse(req.body);
    const invoice = await db
      .$transaction(async (tx) => {
        const current = await lockInvoice(tx, req.params.id);
        const paid = paidOf(current);
        if (fields.total !== undefined && paid.gt(fields.total)) {
          throw new HttpError(409, "TOTAL_BELOW_PAID", `El total no puede ser menor que lo ya pagado (${paid.toFixed(2)})`);
        }
        if (cancelled && paid.gt(0)) {
          throw new HttpError(409, "INVOICE_HAS_PAYMENTS", "La factura tiene pagos. Quítalos antes de cancelarla");
        }
        checkDates(
          issuedAt ?? dateOnly(current.issuedAt),
          dueDate === undefined ? current.dueDate && dateOnly(current.dueDate) : dueDate
        );
        return tx.invoice.update({
          where: { id: current.id },
          data: {
            ...fields,
            // Sin mandar notas no se tocan (el esquema convierte lo ausente en null).
            notes: req.body.notes === undefined ? undefined : fields.notes,
            issuedAt: issuedAt ? fromDateOnly(issuedAt) : undefined,
            dueDate: dueDate === undefined ? undefined : dueDate ? fromDateOnly(dueDate) : null,
            cancelledAt: cancelled === undefined ? undefined : cancelled ? (current.cancelledAt ?? new Date()) : null,
          },
          include,
        });
      })
      .catch(folioTaken(fields.folio));
    res.json(invoiceView(invoice));
  })
);

invoicesRouter.post(
  "/:id/payments",
  asyncHandler(async (req, res) => {
    const input = PaymentInput.parse(req.body);
    const invoice = await db.$transaction(async (tx) => {
      const current = await lockInvoice(tx, req.params.id);
      if (current.cancelledAt) throw new HttpError(409, "INVOICE_CANCELLED", "La factura está cancelada");
      const balance = current.total.minus(paidOf(current));
      if (balance.lt(input.amount)) {
        throw new HttpError(409, "PAYMENT_EXCEEDS_BALANCE", `El pago es mayor que el saldo (${balance.toFixed(2)})`);
      }
      await tx.invoicePayment.create({
        data: { ...input, invoiceId: current.id, paidAt: fromDateOnly(input.paidAt) },
      });
      return tx.invoice.findUniqueOrThrow({ where: { id: current.id }, include });
    });
    res.status(201).json(invoiceView(invoice));
  })
);

/** Quita un pago capturado por error. */
invoicesRouter.delete(
  "/:id/payments/:paymentId",
  asyncHandler(async (req, res) => {
    const { count } = await db.invoicePayment.deleteMany({ where: { id: req.params.paymentId, invoiceId: req.params.id } });
    if (count === 0) throw new HttpError(404, "PAYMENT_NOT_FOUND", "Pago no encontrado");
    res.json(invoiceView(await db.invoice.findUniqueOrThrow({ where: { id: req.params.id }, include })));
  })
);
