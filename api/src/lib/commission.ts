/**
 * Plan por comisión (p. ej. AXZY Barber): se cobra un porcentaje de lo que la app reportó como
 * vendido en un mes ya cerrado, con un mínimo (el `price` del plan) y un tope (`maxAmount`).
 *
 * - El mínimo sólo aplica a meses completos: el mes en que se dio de alta el cliente (si no fue el
 *   día 1) se cobra sólo el porcentaje, para no cobrar un mes entero por unos días.
 * - El tope siempre aplica.
 * - Lo que la app ya cobró de comisión en el mes (p. ej. Mercado Pago en cada pago en línea) se
 *   resta del monto: el cobro mensual es sólo la diferencia, nunca negativa.
 * - Todo en centavos para no arrastrar errores de punto flotante.
 */
export interface CommissionTerms {
  /** Porcentaje, p. ej. 3 = 3 %. */
  percent: number;
  /** Mínimo mensual en centavos (0 = sin mínimo). */
  floorCents: number;
  /** Tope mensual en centavos (null = sin tope). */
  capCents: number | null;
}

export interface CommissionResult {
  salesCents: number;
  commissionCents: number;
  /** Lo que toca en el mes (con mínimo y tope), antes de restar lo ya cobrado. */
  amountCents: number;
  /** Comisión que la app ya cobró en el mes. */
  paidCents: number;
  /** Lo que falta cobrar: amountCents - paidCents, mínimo 0. */
  dueCents: number;
  /** Qué regla decidió el monto, para explicarlo en el concepto del cobro. */
  rule: "percent" | "floor" | "cap";
}

export const commissionFor = (terms: CommissionTerms, salesCents: number, fullMonth: boolean, paidCents = 0): CommissionResult => {
  const commissionCents = Math.round((Math.max(0, salesCents) * terms.percent) / 100);
  let amountCents = commissionCents;
  let rule: CommissionResult["rule"] = "percent";
  if (fullMonth && amountCents < terms.floorCents) {
    amountCents = terms.floorCents;
    rule = "floor";
  }
  if (terms.capCents !== null && amountCents > terms.capCents) {
    amountCents = terms.capCents;
    rule = "cap";
  }
  const paid = Math.max(0, paidCents);
  return { salesCents: Math.max(0, salesCents), commissionCents, amountCents, paidCents: paid, dueCents: Math.max(0, amountCents - paid), rule };
};

const money = (cents: number) => `$${(cents / 100).toLocaleString("es-MX", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/** Concepto del cobro: "Comisión 3 % de $19,500 en ventas" (+ mínimo o tope si aplicó). */
export const commissionConcept = (terms: CommissionTerms, r: CommissionResult): string => {
  let base = `Comisión ${terms.percent} % de ${money(r.salesCents)} en ventas`;
  if (r.rule === "floor") base = `${base} (mínimo mensual ${money(terms.floorCents)})`;
  if (r.rule === "cap") base = `${base} (tope mensual ${money(terms.capCents ?? 0)})`;
  if (r.paidCents > 0) base = `${base}, menos ${money(Math.min(r.paidCents, r.amountCents))} ya cobrado en pagos en línea`;
  return base;
};
