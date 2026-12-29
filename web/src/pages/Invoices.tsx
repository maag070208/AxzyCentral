import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { ITBadget, ITButton, ITConfirmDialog, ITDatePicker, ITDialog, ITInput, ITSegmentedControl, ITSelect } from "@axzydev/axzy_ui_system";
import { useSearchParams } from "react-router-dom";
import { LuBanknote, LuPencil, LuPlus, LuSearch, LuTrash2 } from "react-icons/lu";
import { api, dateText, money, type ClientSummary, type Invoice, type InvoiceBody } from "../api";
import { CountUpMoney, errorOf, isoDate } from "../shared";
import { useNotify } from "../toast";
import { Card, Empty, IconAction, Initials, Page, StatCard, TableWrap, Td, Th } from "../ui";

type Filter = "" | "OPEN" | "OVERDUE" | "PAID" | "CANCELLED";

const METHODS = ["Transferencia", "Efectivo", "Tarjeta", "Cheque"].map((value) => ({ value, label: value }));
const DIALOG = "w-[min(94vw,560px)] max-h-[92dvh] overflow-y-auto";

/** La fecha local, no la UTC: en Tijuana por la tarde ya sería "mañana". */
const localToday = () => isoDate(new Date());
const isOpen = (i: Invoice) => i.status === "PENDING" || i.status === "PARTIAL";
const isOverdue = (i: Invoice) => isOpen(i) && !!i.dueDate && i.dueDate < localToday();
const sum = (list: Invoice[], field: "total" | "paid" | "balance") => list.reduce((total, i) => total + Number(i[field]), 0);
const count = (n: number) => `${n} factura${n === 1 ? "" : "s"}`;

/** Calendario que trabaja con fechas `AAAA-MM-DD`, como la API. */
function DateField({ name, label, value, onChange }: { name: string; label: string; value: string; onChange: (value: string) => void }) {
  return (
    <ITDatePicker
      name={name}
      label={label}
      value={value ? new Date(`${value}T12:00:00`) : undefined}
      onChange={(e) => {
        const next = e.target.value;
        if (next instanceof Date) onChange(isoDate(next));
      }}
    />
  );
}

function InvoiceBadge({ invoice }: { invoice: Invoice }) {
  if (invoice.status === "PAID") return <ITBadget color="success" label="Pagada" size="sm" />;
  if (invoice.status === "CANCELLED") return <ITBadget color="gray" label="Cancelada" size="sm" />;
  if (isOverdue(invoice)) return <ITBadget color="danger" label="Vencida" size="sm" />;
  if (invoice.status === "PARTIAL") return <ITBadget color="info" label="Con abonos" size="sm" />;
  return <ITBadget color="warning" label="Por cobrar" size="sm" />;
}

export default function Invoices() {
  const notify = useNotify();
  const [invoices, setInvoices] = useState<Invoice[] | null>(null);
  const [clients, setClients] = useState<ClientSummary[]>([]);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("");
  const [clientId, setClientId] = useState("");
  const [search, setSearch] = useState("");
  const [params, setParams] = useSearchParams();
  const openId = params.get("factura");
  const setOpenId = (id: string | null) => setParams(id ? { factura: id } : {}, { replace: true });
  const [form, setForm] = useState<"new" | Invoice | null>(null);

  const load = useCallback(() => {
    setError("");
    Promise.all([api<Invoice[]>("GET", "/invoices"), api<ClientSummary[]>("GET", "/clients")])
      .then(([list, all]) => {
        setInvoices(list);
        setClients(all);
      })
      .catch((e) => setError(errorOf(e)));
  }, []);
  useEffect(load, [load]);

  /** Pinta la factura que devolvió la API, sin recargar toda la lista. */
  const upsert = (next: Invoice) =>
    setInvoices((list) => {
      const rest = (list ?? []).filter((i) => i.id !== next.id);
      return [next, ...rest].sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
    });

  const all = useMemo(() => (invoices ?? []).filter((i) => !clientId || i.clientId === clientId), [invoices, clientId]);
  const visible = useMemo(() => {
    const text = search.trim().toLowerCase();
    return all.filter((i) => {
      if (filter === "OPEN" && !isOpen(i)) return false;
      if (filter === "OVERDUE" && !isOverdue(i)) return false;
      if ((filter === "PAID" || filter === "CANCELLED") && i.status !== filter) return false;
      return !text || [i.folio, i.concept, i.clientName].some((v) => v.toLowerCase().includes(text));
    });
  }, [all, filter, search]);

  const live = all.filter((i) => i.status !== "CANCELLED");
  const open = live.filter(isOpen);
  const overdue = live.filter(isOverdue);
  const selected = invoices?.find((i) => i.id === openId) ?? null;
  const invoicedClients = clients.filter((c) => invoices?.some((i) => i.clientId === c.id));

  return (
    <Page
      title="Facturas"
      actions={
        <ITButton icon={<LuPlus size={15} />} onClick={() => setForm("new")} disabled={clients.length === 0}>
          Nueva factura
        </ITButton>
      }
      loading={invoices === null && !error}
      error={error || null}
      onRetry={load}
    >
      {invoices !== null &&
        (invoices.length === 0 ? (
          <Empty
            title="Todavía no hay facturas"
            description={clients.length ? "Registra la primera para llevar cuánto te han pagado y cuánto falta." : "Primero da de alta un cliente."}
            action={
              clients.length > 0 && (
                <ITButton icon={<LuPlus size={15} />} onClick={() => setForm("new")}>
                  Nueva factura
                </ITButton>
              )
            }
          />
        ) : (
          <div className="flex flex-col gap-4 ">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard label="Facturado" value={<CountUpMoney value={sum(live, "total")} />} hint={count(live.length)}  />
              <StatCard label="Pagado" value={<CountUpMoney value={sum(live, "paid")} />}   />
              <StatCard label="Por cobrar" value={<CountUpMoney value={sum(open, "balance")} />} hint={`${count(open.length)}`}  />
              <StatCard label="Vencido" value={<CountUpMoney value={sum(overdue, "balance")} />} hint={count(overdue.length)} alert={overdue.length > 0} />
            </div>

            <Card bodyClassName="p-0">
              <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 sm:px-5 xl:flex-row xl:items-center xl:justify-between dark:border-slate-800">
                <div className="min-w-0 overflow-x-auto whitespace-nowrap">
                  <ITSegmentedControl
                    size="sm"
                    options={[
                      { value: "", label: "Todas" },
                      { value: "OPEN", label: "Por cobrar" },
                      { value: "OVERDUE", label: "Vencidas" },
                      { value: "PAID", label: "Pagadas" },
                      { value: "CANCELLED", label: "Canceladas" },
                    ]}
                    value={filter}
                    onChange={(value) => setFilter(value as Filter)}
                  />
                </div>
                <div className="flex w-full flex-col gap-2 sm:flex-row xl:w-auto">
                  {invoicedClients.length > 1 && (
                    <div className="sm:w-56">
                      <ITSelect
                        name="cliente"
                        size="sm"
                        options={[{ value: "ALL", label: "Todos los clientes" }, ...invoicedClients.map((c) => ({ value: c.id, label: c.name }))]}
                        value={clientId || "ALL"}
                        onChange={(e) => setClientId(e.target.value === "ALL" ? "" : String(e.target.value))}
                      />
                    </div>
                  )}
                  <div className="min-w-0 flex-1 xl:w-72">
                    <ITInput name="buscar" size="sm" placeholder="Buscar folio, concepto o cliente" value={search} onChange={(e) => setSearch(e.target.value)} iconLeft={<LuSearch size={14} />} />
                  </div>
                </div>
              </div>

              {visible.length === 0 ? (
                <Empty title="Sin facturas con esos filtros" description="Cambia el estado, el cliente o la búsqueda." />
              ) : (
                <>
                  <div className="hidden xl:block">
                    <TableWrap className="min-w-[820px]">
                      <thead className="bg-slate-50/80 dark:bg-slate-800/40">
                        <tr className="border-b border-slate-100 dark:border-slate-800">
                          <Th className="pl-5">Factura</Th>
                          <Th>Cliente</Th>
                          <Th>Vence</Th>
                          <Th className="text-right">Total</Th>
                          <Th className="text-right">Pagado</Th>
                          <Th className="text-right">Saldo</Th>
                          <Th className="pr-5">Estado</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {visible.map((i) => (
                          <tr key={i.id} onClick={() => setOpenId(i.id)} className="cursor-pointer border-b border-slate-100 last:border-0 dark:border-slate-800">
                            <Td className="pl-5">
                              <button type="button" onClick={() => setOpenId(i.id)} className="block max-w-[240px] text-left">
                                <span className="block truncate font-semibold text-slate-900 dark:text-white">{i.folio}</span>
                                <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{i.concept}</span>
                              </button>
                            </Td>
                            <Td>
                              <span className="flex min-w-0 items-center gap-2.5">
                                <Initials name={i.clientName} size="sm" />
                                <span className="max-w-[180px] truncate">{i.clientName}</span>
                              </span>
                            </Td>
                            <Td className={`whitespace-nowrap ${isOverdue(i) ? "font-semibold text-rose-700! dark:text-rose-400!" : ""}`}>{dateText(i.dueDate)}</Td>
                            <Td className="text-right tabular-nums">{money(i.total)}</Td>
                            <Td className="text-right tabular-nums">{money(i.paid)}</Td>
                            <Td className="text-right font-semibold tabular-nums">{money(i.balance)}</Td>
                            <Td className="whitespace-nowrap pr-5">
                              <InvoiceBadge invoice={i} />
                            </Td>
                          </tr>
                        ))}
                      </tbody>
                    </TableWrap>
                  </div>

                  <ul className="divide-y divide-slate-100 xl:hidden dark:divide-slate-800">
                    {visible.map((i) => (
                      <li key={i.id}>
                        <button type="button" onClick={() => setOpenId(i.id)} className="flex w-full flex-col gap-1.5 px-4 py-3 text-left">
                          <span className="flex w-full items-start justify-between gap-3">
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">{i.folio}</span>
                              <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                                {i.clientName} · {i.concept}
                              </span>
                            </span>
                            <span className="shrink-0 whitespace-nowrap">
                              <InvoiceBadge invoice={i} />
                            </span>
                          </span>
                          <span className="flex w-full items-end justify-between gap-3">
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              {i.dueDate ? `Vence ${dateText(i.dueDate)}` : `Emitida ${dateText(i.issuedAt)}`}
                            </span>
                            <span className="text-right">
                              <span className="block text-lg font-bold leading-tight tabular-nums text-slate-900 dark:text-white">{money(isOpen(i) ? i.balance : i.total)}</span>
                              <span className="block text-xs text-slate-500 dark:text-slate-400">{isOpen(i) ? `de ${money(i.total)}` : "Total"}</span>
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </Card>
          </div>
        ))}

      {selected && !form && (
        <InvoiceDialog key={selected.id} invoice={selected} onChange={upsert} onEdit={() => setForm(selected)} onClose={() => setOpenId(null)} />
      )}
      {form && (
        <InvoiceForm
          invoice={form === "new" ? null : form}
          clients={clients}
          onClose={() => setForm(null)}
          onSaved={(saved) => {
            upsert(saved);
            notify(form === "new" ? `Factura ${saved.folio} registrada` : `Factura ${saved.folio} actualizada`);
            setForm(null);
          }}
        />
      )}
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* Alta y edición                                                      */
/* ------------------------------------------------------------------ */

function InvoiceForm({
  invoice,
  clients,
  onClose,
  onSaved,
}: {
  invoice: Invoice | null;
  clients: ClientSummary[];
  onClose: () => void;
  onSaved: (invoice: Invoice) => void;
}) {
  const notify = useNotify();
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({
    clientId: invoice?.clientId ?? (clients.length === 1 ? clients[0].id : ""),
    folio: invoice?.folio ?? "",
    concept: invoice?.concept ?? "",
    total: invoice ? String(Number(invoice.total)) : "",
    issuedAt: invoice?.issuedAt ?? localToday(),
    dueDate: invoice?.dueDate ?? "",
    notes: invoice?.notes ?? "",
  });
  const set = (key: keyof typeof f) => (e: { target: { value: unknown } }) => setF((prev) => ({ ...prev, [key]: String(e.target.value) }));
  const badDates = f.dueDate !== "" && f.dueDate < f.issuedAt;
  const ready = f.clientId && f.folio.trim() && f.concept.trim().length >= 2 && Number(f.total) > 0 && f.issuedAt && !badDates;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    const body: InvoiceBody = {
      folio: f.folio.trim(),
      concept: f.concept.trim(),
      total: Number(f.total),
      issuedAt: f.issuedAt,
      dueDate: f.dueDate || null,
      notes: f.notes.trim() || null,
    };
    try {
      onSaved(
        invoice
          ? await api<Invoice>("PATCH", `/invoices/${invoice.id}`, body)
          : await api<Invoice>("POST", "/invoices", { ...body, clientId: f.clientId })
      );
    } catch (err) {
      notify(errorOf(err), "error");
      setBusy(false);
    }
  };

  return (
    <ITDialog isOpen onClose={onClose} title={invoice ? `Editar factura ${invoice.folio}` : "Nueva factura"} className={DIALOG}>
      <form onSubmit={save} className="flex flex-col gap-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          {!invoice && (
            <div className="sm:col-span-2">
              <ITSelect
                name="clientId"
                label="Cliente"
                placeholder="Elige un cliente"
                options={clients.map((c) => ({ value: c.id, label: c.name }))}
                value={f.clientId}
                onChange={set("clientId")}
                required
              />
            </div>
          )}
          <ITInput name="folio" label="Folio" value={f.folio} onChange={set("folio")} placeholder="A-102" required />
          <ITInput name="total" type="number" label="Total con impuestos (MXN)" value={f.total} onChange={set("total")} placeholder="0.00" required />
          <div className="sm:col-span-2">
            <ITInput name="concept" label="Concepto" value={f.concept} onChange={set("concept")} placeholder="Desarrollo del sistema, diciembre" required />
          </div>
          <DateField name="issuedAt" label="Fecha de emisión" value={f.issuedAt} onChange={(issuedAt) => setF((prev) => ({ ...prev, issuedAt }))} />
          <div>
            <DateField name="dueDate" label="Vence (opcional)" value={f.dueDate} onChange={(dueDate) => setF((prev) => ({ ...prev, dueDate }))} />
            {f.dueDate && (
              <button type="button" onClick={() => setF((prev) => ({ ...prev, dueDate: "" }))} className="mt-1 text-xs font-medium text-axzy-deep underline-offset-2 hover:underline dark:text-axzy-teal">
                Quitar vencimiento
              </button>
            )}
          </div>
          <div className="sm:col-span-2">
            <ITInput name="notes" label="Notas (opcional)" value={f.notes} onChange={set("notes")} />
          </div>
        </div>
        {badDates && (
          <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">
            El vencimiento no puede ser anterior a la emisión.
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <ITButton type="button" variant="text" color="gray" onClick={onClose}>
            Cancelar
          </ITButton>
          <ITButton type="submit" disabled={busy || !ready}>
            {busy ? "Guardando…" : invoice ? "Guardar cambios" : "Registrar factura"}
          </ITButton>
        </div>
      </form>
    </ITDialog>
  );
}

/* ------------------------------------------------------------------ */
/* Detalle con sus pagos                                               */
/* ------------------------------------------------------------------ */

function InvoiceDialog({
  invoice,
  onChange,
  onEdit,
  onClose,
}: {
  invoice: Invoice;
  onChange: (invoice: Invoice) => void;
  onEdit: () => void;
  onClose: () => void;
}) {
  const notify = useNotify();
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [amount, setAmount] = useState(String(Number(invoice.balance)));
  const [paidAt, setPaidAt] = useState(localToday());
  const [method, setMethod] = useState(METHODS[0].value);
  const [reference, setReference] = useState("");
  const tooMuch = Number(amount) > Number(invoice.balance);
  const cancelled = invoice.status === "CANCELLED";
  const removed = invoice.payments.find((p) => p.id === removing);

  const run = async (request: Promise<Invoice>, message: string) => {
    setBusy(true);
    try {
      const next = await request;
      onChange(next);
      setAmount(String(Number(next.balance)));
      setReference("");
      notify(message);
    } catch (e) {
      notify(errorOf(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const pay = (e: FormEvent) => {
    e.preventDefault();
    void run(
      api<Invoice>("POST", `/invoices/${invoice.id}/payments`, { amount: Number(amount), paidAt, method, reference: reference.trim() || null }),
      `Pago de ${money(amount)} registrado`
    );
  };

  return (
    <>
      <ITDialog isOpen onClose={onClose} title={`Factura ${invoice.folio}`} className={DIALOG}>
        <div className="flex flex-col gap-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">{invoice.clientName}</p>
              <p className="text-sm text-slate-600 dark:text-slate-300">{invoice.concept}</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Emitida {dateText(invoice.issuedAt)}
                {invoice.dueDate ? ` · Vence ${dateText(invoice.dueDate)}` : ""}
              </p>
              {invoice.notes && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{invoice.notes}</p>}
            </div>
            <span className="shrink-0 whitespace-nowrap">
              <InvoiceBadge invoice={invoice} />
            </span>
          </div>

          <dl className="grid grid-cols-3 gap-3 rounded-xl bg-slate-50 p-4 dark:bg-slate-800/50">
            {(
              [
                ["Total", invoice.total],
                ["Pagado", invoice.paid],
                ["Saldo", invoice.balance],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
                <dd className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900 sm:text-base dark:text-white">{money(value)}</dd>
              </div>
            ))}
          </dl>

          <section>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Pagos recibidos</h3>
            {invoice.payments.length === 0 ? (
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Todavía no hay pagos.</p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
                {invoice.payments.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-medium tabular-nums text-slate-900 dark:text-white">{money(p.amount)}</p>
                      <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                        {[dateText(p.paidAt), p.method, p.reference].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <IconAction label={`Quitar el pago de ${money(p.amount)}`} tone="danger" disabled={busy} onClick={() => setRemoving(p.id)}>
                      <LuTrash2 size={14} />
                    </IconAction>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {isOpen(invoice) && (
            <form onSubmit={pay} className="flex flex-col gap-4 border-t border-slate-100 pt-4 dark:border-slate-800" noValidate>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Registrar un pago</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <ITInput name="amount" type="number" label="Importe (MXN)" value={amount} onChange={(e) => setAmount(e.target.value)} required />
                <DateField name="paidAt" label="Fecha del pago" value={paidAt} onChange={setPaidAt} />
                <ITSelect name="method" label="Forma de pago" options={METHODS} value={method} onChange={(e) => setMethod(String(e.target.value))} />
                <ITInput name="reference" label="Referencia (opcional)" value={reference} onChange={(e) => setReference(e.target.value)} />
              </div>
              {tooMuch && (
                <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">
                  El pago es mayor que el saldo de {money(invoice.balance)}.
                </p>
              )}
              <ITButton type="submit" icon={<LuBanknote size={15} />} disabled={busy || !(Number(amount) > 0) || tooMuch || !paidAt} className="self-start">
                {busy ? "Guardando…" : "Registrar pago"}
              </ITButton>
            </form>
          )}

          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            {cancelled ? (
              <ITButton variant="text" color="gray" disabled={busy} onClick={() => void run(api<Invoice>("PATCH", `/invoices/${invoice.id}`, { cancelled: false }), "Factura reactivada")}>
                Reactivar
              </ITButton>
            ) : (
              <ITButton
                variant="text"
                color="danger"
                disabled={busy || invoice.payments.length > 0}
                title={invoice.payments.length > 0 ? "Quita primero sus pagos" : undefined}
                onClick={() => setCancelling(true)}
              >
                Cancelar factura
              </ITButton>
            )}
            <ITButton variant="outlined" icon={<LuPencil size={14} />} onClick={onEdit}>
              Editar
            </ITButton>
          </div>
        </div>
      </ITDialog>

      <ITConfirmDialog
        isOpen={!!removed}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          setRemoving(null);
          void run(api<Invoice>("DELETE", `/invoices/${invoice.id}/payments/${removing}`), "Pago quitado");
        }}
        title="¿Quitar este pago?"
        message={removed ? `Se quita el pago de ${money(removed.amount)} del ${dateText(removed.paidAt)} y vuelve al saldo de la factura.` : ""}
        confirmLabel="Quitar pago"
        cancelLabel="Conservar"
        variant="danger"
      />
      <ITConfirmDialog
        isOpen={cancelling}
        onClose={() => setCancelling(false)}
        onConfirm={() => {
          setCancelling(false);
          void run(api<Invoice>("PATCH", `/invoices/${invoice.id}`, { cancelled: true }), `Factura ${invoice.folio} cancelada`);
        }}
        title={`¿Cancelar la factura ${invoice.folio}?`}
        message="Deja de contar en lo facturado y por cobrar. Aquí solo cambia tu registro: ante el SAT se cancela aparte."
        confirmLabel="Cancelar factura"
        cancelLabel="Volver"
        variant="danger"
      />
    </>
  );
}
