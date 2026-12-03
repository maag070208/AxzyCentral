-- Parte de cada venta que cuenta para la comisión (AXZY Barber: sólo lo pagado en línea).
-- Null = todo el total, como hasta ahora.
ALTER TABLE "sales" ADD COLUMN "commissionBaseCents" INTEGER;
