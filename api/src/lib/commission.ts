/**
 * Plan por comisión (p. ej. AXZY Barber): se cobra un porcentaje de lo que la app reportó como
 * vendido en un mes ya cerrado, con un mínimo (el `price` del plan) y un tope (`maxAmount`).
 *
 * - El mínimo sólo aplica a meses completos: el mes en que se dio de alta el cliente (si no fue el
 *   día 1) se cobra sólo el porcentaje, para no cobrar un mes entero por unos días.
 * - El tope siempre aplica.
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
  amountCents: number;
  /** Qué regla decidió el monto, para explicarlo en el concepto del cobro. */
  rule: "percent" | "floor" | "cap";
}

export const commissionFor = (terms: CommissionTerms, salesCents: number, fullMonth: boolean): CommissionResult => {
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
  return { salesCents: Math.max(0, salesCents), commissionCents, amountCents, rule };
};

const money = (cents: number) => `$${(cents / 100).toLocaleString("es-MX", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/** Concepto del cobro: "Comisión 3 % de $19,500 en ventas" (+ mínimo o tope si aplicó). */
export const commissionConcept = (terms: CommissionTerms, r: CommissionResult): string => {
  const base = `Comisión ${terms.percent} % de ${money(r.salesCents)} en ventas`;
  if (r.rule === "floor") return `${base} (mínimo mensual ${money(terms.floorCents)})`;
  if (r.rule === "cap") return `${base} (tope mensual ${money(terms.capCents ?? 0)})`;
  return base;
};
