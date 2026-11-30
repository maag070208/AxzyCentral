import { Router } from "express";
import type { Plan, Product } from "@prisma/client";
import { z } from "zod";
import { db } from "../db";
import { asyncHandler, HttpError } from "../errors";

const BillingType = z.enum(["RECURRING", "ONE_TIME", "COMMISSION"]);
/** Comisión: porcentaje (0.01–50) y tope opcional; sólo cuentan en planes COMMISSION. */
const Percent = z.number().min(0.01).max(50).nullable();
const MaxAmount = z.number().min(0).max(1_000_000).nullable();

/** Cuántos incluye el plan; null = ilimitados. */
const Limit = z.number().int().min(1).max(1_000).nullable();

const PlanInput = z.object({
  productId: z.string().uuid(),
  name: z.string().trim().min(2).max(80),
  billingType: BillingType.default("RECURRING"),
  price: z.number().min(0).max(1_000_000),
  maxKitchens: Limit.default(null),
  maxWaiters: Limit.default(null),
  commissionPercent: Percent.default(null),
  maxAmount: MaxAmount.default(null),
});
/** Sin `default` en `billingType`: un PATCH que no lo manda no debe tocar el tipo. */
const PlanUpdate = z
  .object({
    name: z.string().trim().min(2).max(80),
    billingType: BillingType,
    price: z.number().min(0).max(1_000_000),
    active: z.boolean(),
    maxKitchens: Limit,
    maxWaiters: Limit,
    commissionPercent: Percent,
    maxAmount: MaxAmount,
  })
  .partial();

/** Un plan por comisión necesita porcentaje, y el tope no puede ser menor que el mínimo. */
const checkCommission = (billingType: string, price: number, percent: number | null | undefined, max: number | null | undefined) => {
  if (billingType !== "COMMISSION") return;
  if (!percent) throw new HttpError(400, "COMMISSION_PERCENT_REQUIRED", "Un plan por comisión necesita el porcentaje");
  if (max != null && max < price) throw new HttpError(400, "COMMISSION_CAP_BELOW_FLOOR", "El tope no puede ser menor que el mínimo mensual");
};

export const planView = (p: Plan & { product?: Product }) => ({
  id: p.id,
  productId: p.productId,
  productName: p.product?.name ?? null,
  name: p.name,
  price: p.price.toFixed(2),
  billingType: p.billingType,
  commissionPercent: p.commissionPercent === null ? null : Number(p.commissionPercent),
  maxAmount: p.maxAmount === null ? null : p.maxAmount.toFixed(2),
  maxKitchens: p.maxKitchens,
  maxWaiters: p.maxWaiters,
  active: p.active,
});

export const plansRouter = Router();

plansRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const productId = typeof req.query.productId === "string" ? req.query.productId : undefined;
    const plans = await db.plan.findMany({
      where: productId ? { productId } : undefined,
      orderBy: [{ active: "desc" }, { productId: "asc" }, { price: "asc" }],
      include: { product: true, _count: { select: { clients: true } } },
    });
    res.json(plans.map((p) => ({ ...planView(p), clients: p._count.clients })));
  })
);

plansRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const input = PlanInput.parse(req.body);
    checkCommission(input.billingType, input.price, input.commissionPercent, input.maxAmount);
    const product = await db.product.findUnique({ where: { id: input.productId } });
    if (!product) throw new HttpError(404, "PRODUCT_NOT_FOUND", "Producto no encontrado");
    res.status(201).json(planView(await db.plan.create({ data: input, include: { product: true } })));
  })
);

/** El producto de un plan no cambia: dejaría clientes con un plan de otro producto. */
plansRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const input = PlanUpdate.parse(req.body);
    const exists = await db.plan.findUnique({ where: { id: req.params.id } });
    if (!exists) throw new HttpError(404, "PLAN_NOT_FOUND", "Plan no encontrado");
    checkCommission(
      input.billingType ?? exists.billingType,
      input.price ?? Number(exists.price),
      input.commissionPercent !== undefined ? input.commissionPercent : exists.commissionPercent && Number(exists.commissionPercent),
      input.maxAmount !== undefined ? input.maxAmount : exists.maxAmount && Number(exists.maxAmount),
    );
    res.json(planView(await db.plan.update({ where: { id: req.params.id }, data: input, include: { product: true } })));
  })
);
