-- Comisión que la app ya cobró sobre cada venta (AXZY Barber: Mercado Pago en el pago en línea).
-- El cobro mensual de los planes por comisión resta lo ya cobrado.
ALTER TABLE "sales" ADD COLUMN "commissionPaidCents" INTEGER NOT NULL DEFAULT 0;
