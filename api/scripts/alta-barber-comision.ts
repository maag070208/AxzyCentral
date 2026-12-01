/**
 * Alta de una barbería de AXZY Barber en la Central con plan por comisión, usando la lógica de la
 * Central (Prisma y newDeviceCode). Idempotente para producto, plan y cliente; cada corrida
 * genera un código nuevo para el dispositivo "AXZY Barber API" (el anterior deja de servir).
 *
 *   DATABASE_URL=… npx tsx scripts/alta-barber-comision.ts "Barbería El Roy" "Victor Tepale" 6647571257 salida.txt
 *
 * El código axc_… se escribe en `salida.txt` (no en la consola): es una credencial.
 */
import { writeFileSync } from "node:fs";
import { db } from "../src/db";
import { newDeviceCode } from "../src/lib/tokens";

const [name, contactName, phone, outFile] = process.argv.slice(2);
if (!name || !outFile) throw new Error("uso: <nombre> <contacto> <teléfono> <archivo de salida>");

async function main() {
  const product =
    (await db.product.findUnique({ where: { key: "BARBER" } })) ??
    (await db.product.create({ data: { key: "BARBER", name: "AXZY Barber", description: "Agenda y reservas en línea para barberías" } }));

  const plan =
    (await db.plan.findFirst({ where: { productId: product.id, name: "Comisión web" } })) ??
    (await db.plan.create({
      data: { productId: product.id, name: "Comisión web", billingType: "COMMISSION", price: 150, commissionPercent: 3, maxAmount: 1500 },
    }));

  const client =
    (await db.client.findFirst({ where: { productId: product.id, name } })) ??
    (await db.client.create({
      data: { productId: product.id, name, contactName: contactName || null, phone: phone || null, planId: plan.id, notes: "Cobro: 3 % de citas web atendidas, mínimo $150, tope $1,500 al mes." },
    }));

  const { code, tokenHash } = newDeviceCode();
  const existing = await db.device.findFirst({ where: { clientId: client.id, name: "AXZY Barber API" } });
  const device = existing
    ? await db.device.update({ where: { id: existing.id }, data: { tokenHash, active: true } })
    : await db.device.create({ data: { clientId: client.id, name: "AXZY Barber API", tokenHash } });

  writeFileSync(outFile, code + "\n", { mode: 0o600 });
  console.log(`✓ ${product.key} · plan "${plan.name}" (${plan.billingType} ${plan.commissionPercent} %, mín ${plan.price}, tope ${plan.maxAmount}) · cliente "${client.name}" · dispositivo ${device.id}`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
