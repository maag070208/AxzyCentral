/**
 * Alta de un hotel de Puerto Nuevo en la Central, usando la lógica de la Central
 * (Prisma y newDeviceCode). Idempotente para producto, plan y cliente; cada
 * corrida genera un código nuevo para el dispositivo "Puerto Nuevo API" (el
 * servidor del hotel) y el anterior deja de servir.
 *
 *   DATABASE_URL=… npx tsx scripts/alta-puerto-nuevo.ts "Hotel Puerto Nuevo" "Marco ISS TECH" 6640000000 salida.txt [precio-mensual]
 *
 * El código axc_… se escribe en `salida.txt` (no en la consola): es una
 * credencial. Va en el `.env` del servidor del hotel como LICENSE_DEVICE_CODE.
 * El precio mensual es opcional; sin él, el cliente queda sin plan (igual se
 * puede suspender a mano para activar el modo prueba).
 */
import { writeFileSync } from "node:fs";
import { db } from "../src/db";
import { newDeviceCode } from "../src/lib/tokens";

const [name, contactName, phone, outFile, priceArg] = process.argv.slice(2);
if (!name || !outFile) {
  throw new Error("uso: <nombre hotel> <contacto> <teléfono> <archivo de salida> [precio mensual]");
}
const price = priceArg ? Number(priceArg) : null;
if (priceArg && !(Number.isFinite(price) && price! >= 0)) {
  throw new Error(`precio mensual inválido: "${priceArg}"`);
}

const DEVICE_NAME = "Puerto Nuevo API";

async function main() {
  const product =
    (await db.product.findUnique({ where: { key: "PUERTO_NUEVO" } })) ??
    (await db.product.create({
      data: {
        key: "PUERTO_NUEVO",
        name: "Puerto Nuevo",
        description: "ERP del hotel: RH, inventario, accesos, Muelle",
      },
    }));

  // El plan es opcional: una licencia por hotel (un servidor), cobro mensual.
  const plan =
    price === null
      ? null
      : (await db.plan.findFirst({ where: { productId: product.id, name: "Mensual" } })) ??
        (await db.plan.create({
          data: { productId: product.id, name: "Mensual", billingType: "RECURRING", price },
        }));

  const client =
    (await db.client.findFirst({ where: { productId: product.id, name } })) ??
    (await db.client.create({
      data: {
        productId: product.id,
        name,
        contactName: contactName || null,
        phone: phone || null,
        planId: plan?.id ?? null,
      },
    }));

  // Un dispositivo por hotel: el servidor. Cada corrida regenera el código.
  const { code, tokenHash } = newDeviceCode();
  const existing = await db.device.findFirst({ where: { clientId: client.id, name: DEVICE_NAME } });
  const device = existing
    ? await db.device.update({ where: { id: existing.id }, data: { tokenHash, active: true } })
    : await db.device.create({ data: { clientId: client.id, name: DEVICE_NAME, tokenHash } });

  writeFileSync(outFile, code + "\n", { mode: 0o600 });
  const planLabel = plan ? `plan "${plan.name}" ($${plan.price}/mes)` : "sin plan";
  console.log(
    `✓ ${product.key} · ${planLabel} · cliente "${client.name}" · dispositivo ${device.id}\n` +
      `  Código escrito en ${outFile} → ponlo en LICENSE_DEVICE_CODE del .env del hotel.`
  );
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
