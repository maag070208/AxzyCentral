import assert from "node:assert/strict";
import { test } from "node:test";
import { commissionConcept, commissionFor } from "./commission";

const barber = { percent: 3, floorCents: 15_000, capCents: 150_000 };

test("cobra el porcentaje de lo vendido", () => {
  const r = commissionFor(barber, 1_950_000, true); // $19,500 vendidos
  assert.equal(r.amountCents, 58_500); // $585
  assert.equal(r.rule, "percent");
});

test("un mes completo con poca venta paga el mínimo", () => {
  const r = commissionFor(barber, 100_000, true); // 3 % de $1,000 = $30
  assert.equal(r.amountCents, 15_000);
  assert.equal(r.rule, "floor");
});

test("el mes de alta (incompleto) no paga mínimo", () => {
  const r = commissionFor(barber, 100_000, false);
  assert.equal(r.amountCents, 3_000);
  assert.equal(r.rule, "percent");
});

test("nunca pasa del tope", () => {
  const r = commissionFor(barber, 9_000_000, true); // 3 % de $90,000 = $2,700
  assert.equal(r.amountCents, 150_000);
  assert.equal(r.rule, "cap");
  assert.match(commissionConcept(barber, r), /tope mensual \$1,500/);
});

test("sin tope ni mínimo es sólo el porcentaje; ventas negativas cuentan como cero", () => {
  assert.equal(commissionFor({ percent: 5, floorCents: 0, capCents: null }, 10_000_000, true).amountCents, 500_000);
  assert.equal(commissionFor(barber, -5_000, false).amountCents, 0);
});

test("resta lo que ya se cobró en línea y nunca queda negativo", () => {
  const r = commissionFor(barber, 1_950_000, true, 20_000); // $585 menos $200 ya cobrados
  assert.equal(r.amountCents, 58_500);
  assert.equal(r.dueCents, 38_500);
  assert.match(commissionConcept(barber, r), /menos \$200 ya cobrado en pagos en línea/);
  assert.equal(commissionFor(barber, 1_000_000, true, 40_000).dueCents, 0); // $300 ya cubiertos
});

test("con el tope, lo ya cobrado cuenta contra el tope", () => {
  const r = commissionFor(barber, 9_000_000, true, 150_000); // tope $1,500 ya cobrado en línea
  assert.equal(r.amountCents, 150_000);
  assert.equal(r.dueCents, 0);
});

test("el mínimo se completa con lo ya cobrado", () => {
  const r = commissionFor(barber, 200_000, true, 6_000); // 3 % de $2,000 = $60 → mínimo $150; ya $60
  assert.equal(r.dueCents, 9_000);
});
