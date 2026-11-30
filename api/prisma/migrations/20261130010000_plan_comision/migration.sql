-- Plan por comisión (AXZY Barber): porcentaje de lo vendido en el mes, con mínimo (price)
-- y tope (maxAmount). Los cobros siguen siendo mensuales (kind RECURRING, con period).
ALTER TYPE "BillingType" ADD VALUE 'COMMISSION';

ALTER TABLE "plans" ADD COLUMN "commissionPercent" DECIMAL(5,2);
ALTER TABLE "plans" ADD COLUMN "maxAmount" DECIMAL(10,2);
