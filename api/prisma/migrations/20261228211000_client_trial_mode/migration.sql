-- Modo pruebas por cliente: marca "Versión de prueba" en su sistema, sin bloquear nada.
ALTER TABLE "clients" ADD COLUMN "trialMode" BOOLEAN NOT NULL DEFAULT false;
