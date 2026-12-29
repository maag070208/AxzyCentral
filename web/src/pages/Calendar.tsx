import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { ITButton, ITCalendar } from "@axzydev/axzy_ui_system";
import { LuChevronLeft, LuChevronRight } from "react-icons/lu";
import { api, listPayments, money, paymentConcept, type Invoice, type PaymentRow } from "../api";
import QuickPayDialog from "../components/QuickPayDialog";
import { errorOf, isoDate } from "../shared";
import { Card, IconAction, Page, StatCard } from "../ui";

type State = "paid" | "due" | "overdue";
type Entry = {
  id: string;
  date: string;
  state: State;
  amount: number;
  clientId: string;
  clientName: string;
  detail: string;
  /** Factura a la que pertenece; sin ella es un cobro del plan. */
  invoiceId?: string;
};

const STATE_LABEL: Record<State, string> = { paid: "Pagado", due: "Por cobrar", overdue: "Vencido" };
const STATE_TEXT: Record<State, string> = {
  paid: "text-emerald-700 dark:text-emerald-400",
  due: "text-amber-700 dark:text-amber-400",
  overdue: "text-rose-700 dark:text-rose-400",
};
const STATE_DOT: Record<State, string> = { paid: "bg-emerald-600", due: "bg-amber-500", overdue: "bg-rose-600" };

const localDay = (iso: string) => (iso.length === 10 ? iso : isoDate(new Date(iso)));
const total = (list: Entry[]) => list.reduce((sum, e) => sum + e.amount, 0);
const longDay = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" });
const whole = (n: number) => `$${Math.round(n).toLocaleString("es-MX")}`;
const short = (n: number) => (n >= 1000 ? `$${(n / 1000).toLocaleString("es-MX", { maximumFractionDigits: 1 })}k` : whole(n));

/** Une cobros y facturas: lo pagado en el día en que se pagó, lo pendiente en el día en que vence. */
function entriesOf(payments: PaymentRow[], invoices: Invoice[]): Entry[] {
  const today = isoDate(new Date());
  const entries: Entry[] = [];
  for (const p of payments) {
    if (p.status === "CANCELLED") continue;
    const paid = p.status === "PAID";
    const date = paid && p.paidAt ? localDay(p.paidAt) : p.dueDate;
    entries.push({
      id: p.id,
      date,
      state: paid ? "paid" : date < today ? "overdue" : "due",
      amount: Number(p.amount),
      clientId: p.clientId,
      clientName: p.clientName,
      detail: `Cobro · ${paymentConcept(p)}`,
    });
  }
  for (const i of invoices) {
    if (i.status === "CANCELLED") continue;
    const base = { clientId: i.clientId, clientName: i.clientName, invoiceId: i.id };
    for (const p of i.payments)
      entries.push({ ...base, id: p.id, date: localDay(p.paidAt), state: "paid", amount: Number(p.amount), detail: `Pago de factura ${i.folio}` });
    if (i.dueDate && Number(i.balance) > 0)
      entries.push({ ...base, id: i.id, date: i.dueDate, state: i.dueDate < today ? "overdue" : "due", amount: Number(i.balance), detail: `Factura ${i.folio}` });
  }
  return entries.sort((a, b) => a.date.localeCompare(b.date) || a.clientName.localeCompare(b.clientName, "es"));
}

/** Calendario de pagos: qué entra, qué falta y qué se venció. */
export default function PaymentCalendar() {
  const navigate = useNavigate();
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState("");
  const [day, setDay] = useState(() => new Date());
  const [pay, setPay] = useState<Entry | null>(null);

  const load = useCallback(() => {
    setError("");
    Promise.all([listPayments(), api<Invoice[]>("GET", "/invoices")])
      .then(([payments, invoices]) => setEntries(entriesOf(payments, invoices)))
      .catch((e) => setError(errorOf(e)));
  }, []);
  useEffect(load, [load]);

  const selected = isoDate(day);
  const month = selected.slice(0, 7);
  const inMonth = useMemo(() => (entries ?? []).filter((e) => e.date.startsWith(month)), [entries, month]);
  const ofDay = inMonth.filter((e) => e.date === selected);
  const others = inMonth.filter((e) => e.date !== selected);

  const move = (delta: number) => {
    const now = new Date();
    const first = new Date(day.getFullYear(), day.getMonth() + delta, 1);
    setDay(first.getFullYear() === now.getFullYear() && first.getMonth() === now.getMonth() ? now : first);
  };

  // ITCalendar no pinta montos en la vista de mes: cada casilla los recibe por
  // variables de CSS, según su posición en la cuadrícula (la semana empieza en lunes).
  const marks = useMemo(() => {
    const offset = (new Date(day.getFullYear(), day.getMonth(), 1).getDay() + 6) % 7;
    const byDay = new Map<string, Entry[]>();
    for (const e of inMonth) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);
    return [...byDay]
      .map(([date, list]) => {
        const state = list.some((e) => e.state === "overdue") ? "overdue" : list.some((e) => e.state === "due") ? "due" : "paid";
        const amount = total(list);
        return `.axc-paycal .grid.gap-1 > button:nth-child(${offset + Number(date.slice(8))}) { --mark: "${whole(amount)}"; --mark-short: "${short(amount)}"; --mark-color: var(--cal-${state}); }`;
      })
      .join("\n");
  }, [inMonth, day]);

  const open = (e: Entry) => {
    if (e.invoiceId) navigate(`/facturas?factura=${e.invoiceId}`);
    else if (e.state === "paid") navigate(`/clientes/${e.clientId}`);
    else setPay(e);
  };

  const row = (e: Entry, withDate: boolean) => (
    <li key={e.id}>
      <button type="button" onClick={() => open(e)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50">
        {withDate && <span className="w-6 shrink-0 text-center text-base font-semibold tabular-nums text-slate-500 dark:text-slate-400">{Number(e.date.slice(8))}</span>}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-slate-900 dark:text-white">{e.clientName}</span>
          <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{e.detail}</span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block text-sm font-semibold tabular-nums text-slate-900 dark:text-white">{money(e.amount)}</span>
          <span className={`block text-xs ${STATE_TEXT[e.state]}`}>{STATE_LABEL[e.state]}</span>
        </span>
      </button>
    </li>
  );

  const monthName = day.toLocaleDateString("es-MX", { month: "long", year: "numeric" });

  return (
    <Page title="Calendario de pagos" loading={entries === null && !error} error={error || null} onRetry={load}>
      <div className="order-last grid grid-cols-1 gap-3 sm:order-none sm:grid-cols-3">
        {(["paid", "due", "overdue"] as const).map((state) => {
          const list = inMonth.filter((e) => e.state === state);
          return (
            <StatCard
              key={state}
              label={STATE_LABEL[state]}
              value={money(total(list))}
              hint={`${list.length} este mes`}
              alert={state === "overdue" && list.length > 0}
            />
          );
        })}
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card
          title={<span className="inline-block first-letter:uppercase">{monthName}</span>}
          actions={
            <>
              <IconAction label="Mes anterior" onClick={() => move(-1)}>
                <LuChevronLeft size={16} />
              </IconAction>
              <ITButton size="sm" variant="outlined" color="gray" onClick={() => setDay(new Date())}>
                Hoy
              </ITButton>
              <IconAction label="Mes siguiente" onClick={() => move(1)}>
                <LuChevronRight size={16} />
              </IconAction>
            </>
          }
          bodyClassName="p-0"
        >
          <style>{marks}</style>
          <div className="axc-paycal" style={{ "--it-calendar-border": "transparent" } as CSSProperties}>
            <ITCalendar mode="month" value={day} onChange={setDay} className="rounded-none! shadow-none!" />
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 px-5 pb-4 text-xs text-slate-600 dark:text-slate-300">
            {(["paid", "due", "overdue"] as const).map((state) => (
              <span key={state} className="inline-flex items-center gap-1.5">
                <span aria-hidden className={`h-2 w-2 rounded-full ${STATE_DOT[state]}`} />
                {STATE_LABEL[state]}
              </span>
            ))}
          </div>
        </Card>

        <div className="flex flex-col gap-4">
          <Card title={<span className="inline-block first-letter:uppercase">{longDay(selected)}</span>} bodyClassName="p-0">
            {ofDay.length === 0 ? (
              <p className="px-4 py-4 text-sm text-slate-500 dark:text-slate-400">Sin pagos este día</p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">{ofDay.map((e) => row(e, false))}</ul>
            )}
          </Card>
          {others.length > 0 && (
            <Card title={ofDay.length ? "Lo demás del mes" : "Todo el mes"} bodyClassName="p-0">
              <ul className="max-h-[420px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">{others.map((e) => row(e, true))}</ul>
            </Card>
          )}
        </div>
      </div>

      <QuickPayDialog isOpen={pay !== null} clientId={pay?.clientId ?? null} clientName={pay?.clientName} onClose={() => setPay(null)} onChanged={load} />
    </Page>
  );
}
