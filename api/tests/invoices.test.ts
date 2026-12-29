/** Facturas y sus pagos contra la API real y la BD local de pruebas. */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import bcrypt from "bcryptjs";
import { createApp } from "../src/app";
import { db } from "../src/db";
import { newDeviceCode } from "../src/lib/tokens";

let server: Server;
let base = "";
let token = "";
let clientId = "";
const { code, tokenHash } = newDeviceCode();

const call = async (method: string, path: string, body?: unknown, auth = token) => {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
};

before(async () => {
  await db.$executeRawUnsafe('TRUNCATE "invoices", "invoice_payments", "devices", "payments", "clients", "admins" CASCADE');
  await db.admin.create({ data: { username: "yo", name: "Yo", passwordHash: await bcrypt.hash("clave-de-prueba-123", 4) } });
  const product = await db.product.findUniqueOrThrow({ where: { key: "TAQUERIA" } });
  const client = await db.client.create({
    data: { productId: product.id, name: "Hotel de prueba", devices: { create: { name: "API", tokenHash } } },
  });
  clientId = client.id;
  server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  token = (await call("POST", "/auth/login", { username: "yo", password: "clave-de-prueba-123" }, "")).body.token;
});

after(async () => {
  await db.invoice.deleteMany();
  server.close();
  await db.$disconnect();
});

const invoice = (extra: object = {}) => ({
  clientId, folio: "A-1", concept: "Sistema del hotel", total: 1000.1, issuedAt: "2026-01-10", dueDate: "2026-01-20", ...extra,
});

test("facturas: requiere sesión y valida folio, fechas e importe", async () => {
  assert.equal((await call("GET", "/invoices", undefined, "")).status, 401);
  assert.equal((await call("POST", "/invoices", invoice({ dueDate: "2026-01-09" }))).body.code, "DUE_BEFORE_ISSUED");
  assert.equal((await call("POST", "/invoices", invoice({ issuedAt: "2026-02-31" }))).status, 400);
  assert.equal((await call("POST", "/invoices", invoice({ total: 10.005 }))).status, 400);
  const created = await call("POST", "/invoices", invoice());
  assert.equal(created.status, 201);
  assert.equal(created.body.status, "PENDING");
  assert.equal(created.body.balance, "1000.10");
  assert.equal((await call("POST", "/invoices", invoice())).body.code, "FOLIO_EXISTS");
});

test("pagos: abonos hasta cubrir el total, sin pasarse ni con dos a la vez", async () => {
  const id = (await call("GET", "/invoices")).body[0].id;
  const pay = (amount: number) => call("POST", `/invoices/${id}/payments`, { amount, paidAt: "2026-01-15", method: "Transferencia" });
  const first = await pay(400.05);
  assert.equal(first.body.status, "PARTIAL");
  assert.equal(first.body.balance, "600.05");
  assert.equal((await pay(600.06)).body.code, "PAYMENT_EXCEEDS_BALANCE");
  // Los dos juntos se pasan del saldo: solo uno debe entrar.
  const both = await Promise.all([pay(600.05), pay(600.05)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 409]);
  const paid = (await call("GET", "/invoices")).body[0];
  assert.equal(paid.status, "PAID");
  assert.equal(paid.balance, "0.00");

  assert.equal((await call("PATCH", `/invoices/${id}`, { total: 500 })).body.code, "TOTAL_BELOW_PAID");
  assert.equal((await call("PATCH", `/invoices/${id}`, { cancelled: true })).body.code, "INVOICE_HAS_PAYMENTS");
  for (const p of paid.payments) await call("DELETE", `/invoices/${id}/payments/${p.id}`);
  const cancelled = await call("PATCH", `/invoices/${id}`, { cancelled: true });
  assert.equal(cancelled.body.status, "CANCELLED");
  assert.equal((await pay(1)).body.code, "INVOICE_CANCELLED");
  assert.equal((await call("PATCH", `/invoices/${id}`, { cancelled: false })).body.status, "PENDING");
});

test("editar solo un campo no borra los demás", async () => {
  const id = (await call("GET", "/invoices")).body[0].id;
  await call("PATCH", `/invoices/${id}`, { notes: "Orden 55" });
  const edited = await call("PATCH", `/invoices/${id}`, { concept: "Otro concepto" });
  assert.equal(edited.body.notes, "Orden 55");
  assert.equal(edited.body.dueDate, "2026-01-20");
});

test("modo pruebas: se enciende por cliente, viaja en la licencia y no la suspende", async () => {
  assert.equal((await call("GET", "/license", undefined, code)).body.trial, false);
  assert.equal((await call("PATCH", `/clients/${clientId}`, { trialMode: true })).body.trialMode, true);
  const license = (await call("GET", "/license", undefined, code)).body;
  assert.equal(license.trial, true);
  assert.equal(license.status, "ACTIVE");
  await call("PATCH", `/clients/${clientId}`, { trialMode: false });
  assert.equal((await call("GET", "/license", undefined, code)).body.trial, false);
});

test("productos: solo los de restaurante piden cocinas y meseras", async () => {
  const products = (await call("GET", "/products")).body as any[];
  const taqueria = products.find((p) => p.key === "TAQUERIA");
  assert.deepEqual([taqueria.restaurant, taqueria.sales], [true, true]);
  const key = `HOTEL_${Date.now()}`;
  const hotel = (await call("POST", "/products", { key, name: "Hotel" })).body;
  assert.deepEqual([hotel.restaurant, hotel.sales], [false, false]);
  const shop = (await call("PATCH", `/products/${hotel.id}`, { features: { ...hotel.features, sales: true } })).body;
  assert.deepEqual([shop.restaurant, shop.sales], [false, true]);
  await db.product.delete({ where: { id: hotel.id } });
});

test("una factura vencida no cambia la licencia del cliente", async () => {
  const license = await call("GET", "/license", undefined, code);
  assert.equal(license.body.status, "ACTIVE");
  assert.equal(license.body.nextDueDate, null);
});
