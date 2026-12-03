import type { PaymentKind, Plan, Prisma } from "@prisma/client";
import { db } from "../db";
import { HttpError } from "../errors";
import { commissionConcept, commissionFor } from "./commission";
import { dateOnly, fromDateOnly, nextPeriod, periodOf, periodPlusMonths, recurringDueDate } from "./recurrence";

/** Lo que puede mandar la consola al generar un cobro; todo es opcional. */
export interface ChargeInput {
  /** Si no viene, se usa el precio del plan. */
  amount?: number;
  /** Fecha `YYYY-MM-DD`; solo la usan los cobros únicos. */
  dueDate?: string;
  concept?: string | null;
}

export interface ChargeData {
  kind: PaymentKind;
  period: string | null;
  amount: Prisma.Decimal | number;
  dueDate: Date;
  concept: string | null;
  /** Sólo cuando ya está cubierto (comisión cobrada completa en línea): se registra pagado. */
  status?: "PAID";
  paidAt?: Date;
  method?: string;
}

/** Día de calendario de hoy en UTC, para los cobros que vencen hoy. */
const today = (now: Date): Date => fromDateOnly(dateOnly(now));

/**
 * Plan `ONE_TIME`: un solo cobro por cliente. En cuanto existe cualquier cobro
 * único (aunque esté pagado o cancelado) ya no se genera otro.
 */
const oneTimeCharge = async (clientId: string, plan: Plan, input: ChargeInput, now: Date): Promise<ChargeData> => {
  const already = await db.payment.findFirst({ where: { clientId, kind: "ONE_TIME" }, select: { id: true } });
  if (already) throw new HttpError(409, "ALREADY_CHARGED", "Este cliente ya tiene su cobro único");
  return {
    kind: "ONE_TIME",
    period: null,
    amount: input.amount ?? plan.price,
    dueDate: input.dueDate ? fromDateOnly(input.dueDate) : today(now),
    concept: input.concept ?? plan.name,
  };
};

/**
 * Plan `RECURRING`: el siguiente mes del último periodo cobrado (o el actual si
 * es el primero), con el mismo día de vencimiento acotado a 1..28. Nunca se
 * genera si ya hay un cobro PENDING: así no se duplican cobros.
 */
const recurringCharge = async (clientId: string, plan: Plan, input: ChargeInput, now: Date): Promise<ChargeData> => {
  const pending = await db.payment.findFirst({ where: { clientId, status: "PENDING" }, select: { id: true } });
  if (pending) throw new HttpError(409, "CHARGE_PENDING", "Ya hay un cobro pendiente para este cliente");
  const last = await db.payment.findFirst({
    where: { clientId, kind: "RECURRING", period: { not: null } },
    orderBy: { period: "desc" },
    select: { period: true, dueDate: true },
  });
  const period = nextPeriod(last?.period, now);
  return {
    kind: "RECURRING",
    period,
    amount: input.amount ?? plan.price,
    dueDate: recurringDueDate(period, last?.dueDate ?? null, now),
    concept: input.concept ?? null,
  };
};

/**
 * Ventas (no canceladas) cuyo cierre cae en el periodo `YYYY-MM`, en la hora local del negocio:
 * lo que cuenta para la comisión (`commissionBaseCents`, o el total si la app no lo manda) y la
 * comisión que la app ya cobró sobre ellas.
 */
export const salesInPeriod = async (clientId: string, period: string): Promise<{ salesCents: number; paidCents: number }> => {
  const start = fromDateOnly(`${period}-01`);
  const end = fromDateOnly(`${periodPlusMonths(period, 1)}-01`);
  // Margen de un día a cada lado: la hora local puede estar hasta ±14 h de UTC.
  const rows = await db.sale.findMany({
    where: { clientId, cancelled: false, closedAt: { gte: new Date(start.getTime() - 86_400_000), lt: new Date(end.getTime() + 86_400_000) } },
    select: { closedAt: true, utcOffsetMin: true, totalCents: true, commissionBaseCents: true, commissionPaidCents: true },
  });
  const inPeriod = rows.filter((r) => r.closedAt && periodOf(new Date(r.closedAt.getTime() + r.utcOffsetMin * 60_000)) === period);
  return {
    salesCents: inPeriod.reduce((sum, r) => sum + (r.commissionBaseCents ?? r.totalCents), 0),
    paidCents: inPeriod.reduce((sum, r) => sum + r.commissionPaidCents, 0),
  };
};

/** Total vendido en el periodo (ver `salesInPeriod`). */
export const salesCentsInPeriod = async (clientId: string, period: string): Promise<number> => (await salesInPeriod(clientId, period)).salesCents;

/**
 * Plan `COMMISSION`: el mes siguiente al último cobrado (o el mes de alta del cliente), sólo si
 * ya terminó. El monto sale de las ventas que reportó la app en ese mes (ver `commissionFor`).
 */
const commissionCharge = async (client: { id: string; createdAt: Date }, plan: Plan, input: ChargeInput, now: Date): Promise<ChargeData> => {
  const pending = await db.payment.findFirst({ where: { clientId: client.id, status: "PENDING" }, select: { id: true } });
  if (pending) throw new HttpError(409, "CHARGE_PENDING", "Ya hay un cobro pendiente para este cliente");
  const last = await db.payment.findFirst({
    where: { clientId: client.id, kind: "RECURRING", period: { not: null } },
    orderBy: { period: "desc" },
    select: { period: true },
  });
  const period = last?.period ? periodPlusMonths(last.period, 1) : periodOf(client.createdAt);
  if (period >= periodOf(now)) {
    throw new HttpError(409, "PERIOD_OPEN", `La comisión de ${period} se cobra cuando termine el mes`);
  }
  const terms = {
    percent: Number(plan.commissionPercent ?? 0),
    floorCents: Math.round(Number(plan.price) * 100),
    capCents: plan.maxAmount === null ? null : Math.round(Number(plan.maxAmount) * 100),
  };
  const fullMonth = periodOf(client.createdAt) !== period || client.createdAt.getUTCDate() === 1;
  const sales = await salesInPeriod(client.id, period);
  const result = commissionFor(terms, sales.salesCents, fullMonth, sales.paidCents);
  // Si los pagos en línea ya cubrieron la comisión, el mes queda registrado como pagado ($0).
  const covered = input.amount === undefined && result.dueCents === 0 && result.paidCents > 0;
  return {
    kind: "RECURRING",
    period,
    amount: input.amount ?? result.dueCents / 100,
    dueDate: input.dueDate ? fromDateOnly(input.dueDate) : today(now),
    concept: input.concept ?? commissionConcept(terms, result),
    ...(covered ? { status: "PAID" as const, paidAt: now, method: "Comisión en pagos en línea" } : {}),
  };
};

/** Siguiente cobro según el plan del cliente (contrato §5.5). Lanza 409 si no aplica. */
export const nextChargeFor = async (
  client: { id: string; createdAt: Date; plan: Plan | null },
  input: ChargeInput,
  now: Date
): Promise<ChargeData> => {
  if (!client.plan) throw new HttpError(409, "PLAN_REQUIRED", "El cliente no tiene plan; asigna uno para generar cobros");
  switch (client.plan.billingType) {
    case "ONE_TIME":
      return oneTimeCharge(client.id, client.plan, input, now);
    case "COMMISSION":
      return commissionCharge(client, client.plan, input, now);
    default:
      return recurringCharge(client.id, client.plan, input, now);
  }
};
