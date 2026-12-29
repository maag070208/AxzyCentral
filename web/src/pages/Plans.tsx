import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { ITBadget, ITButton, ITDialog, ITDropdownMenu, ITInput, ITSegmentedControl, ITSelect } from "@axzydev/axzy_ui_system";
import { LuPlus } from "react-icons/lu";
import { api, money, planLimits, type BillingType, type Plan, type PlanBody, type Product } from "../api";
import { useNotify } from "../toast";
import { BillingTypeBadge, errorOf } from "../shared";
import { Card, Empty, Page, TableWrap, Td, Th } from "../ui";

const PRICE_LABEL: Record<BillingType, string> = {
  RECURRING: "Precio al mes (MXN)",
  ONE_TIME: "Precio único (MXN)",
  COMMISSION: "Mínimo al mes (MXN)",
};
const PRICE_SUFFIX: Record<BillingType, string> = { RECURRING: "/mes", ONE_TIME: "una vez", COMMISSION: "mín/mes" };

/** Vacío = ilimitado. */
const limitOf = (v: string) => (v.trim() === "" ? null : Math.floor(Number(v)));
const limitInvalid = (v: string) => v.trim() !== "" && !(Number(v) >= 1);
const text = (v: string | number | null | undefined) => (v == null ? "" : String(Number(v)));

/** Lo que incluye el plan; cocinas y meseras solo existen en los productos de restaurante. */
const includes = (plan: Plan, product?: Product) => {
  if (product?.restaurant) return planLimits(plan);
  if (plan.maxKitchens == null) return "—";
  return `${plan.maxKitchens} ${plan.maxKitchens === 1 ? "dispositivo" : "dispositivos"}`;
};

export default function Plans() {
  const notify = useNotify();
  const [params, setParams] = useSearchParams();
  const productFilter = params.get("producto") ?? "";
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState("");
  const [form, setForm] = useState<"new" | Plan | null>(null);

  const load = useCallback(() => {
    setError("");
    Promise.all([api<Plan[]>("GET", "/plans"), api<Product[]>("GET", "/products")])
      .then(([pl, pr]) => {
        setPlans(pl);
        setProducts(pr);
      })
      .catch((e) => setError(errorOf(e)));
  }, []);
  useEffect(load, [load]);

  const toggle = async (plan: Plan) => {
    try {
      await api("PATCH", `/plans/${plan.id}`, { active: !plan.active });
      notify(plan.active ? `${plan.name} dado de baja` : `${plan.name} reactivado`);
      load();
    } catch (e) {
      notify(errorOf(e), "error");
    }
  };

  const rows = useMemo(
    () =>
      (plans ?? [])
        .filter((p) => !productFilter || p.productId === productFilter)
        .sort((a, b) => (a.productName ?? "").localeCompare(b.productName ?? "", "es") || Number(a.price) - Number(b.price)),
    [plans, productFilter]
  );
  const productOf = (plan: Plan) => products.find((p) => p.id === plan.productId);
  const activeProducts = products.filter((p) => p.active);
  const menuOf = (p: Plan) => (
    <ITDropdownMenu
      triggerLabel={`Acciones de ${p.name}`}
      items={[
        { id: "edit", label: "Editar", onClick: () => setForm(p) },
        { id: "toggle", label: p.active ? "Dar de baja" : "Reactivar", danger: p.active, onClick: () => void toggle(p) },
      ]}
    />
  );
  const price = (p: Plan) => (
    <>
      <span className="font-semibold tabular-nums text-slate-900 dark:text-white">{money(p.price)}</span>{" "}
      <span className="text-xs text-slate-500 dark:text-slate-400">{PRICE_SUFFIX[p.billingType]}</span>
      {p.billingType === "COMMISSION" && (
        <span className="block text-xs text-slate-500 dark:text-slate-400">
          {p.commissionPercent} % de ventas{p.maxAmount ? `, tope ${money(p.maxAmount)}` : ""}
        </span>
      )}
    </>
  );

  return (
    <Page
      title="Planes"
      actions={
        <>
          {products.length > 1 && (
            <div className="w-52">
              <ITSelect
                name="producto"
                size="sm"
                aria-label="Producto"
                value={productFilter || "ALL"}
                options={[{ value: "ALL", label: "Todos los productos" }, ...products.map((p) => ({ value: p.id, label: p.name }))]}
                onChange={(e) => {
                  if (e.target.value === "ALL") params.delete("producto");
                  else params.set("producto", String(e.target.value));
                  setParams(params, { replace: true });
                }}
              />
            </div>
          )}
          <ITButton icon={<LuPlus size={15} />} onClick={() => setForm("new")} disabled={activeProducts.length === 0}>
            Nuevo plan
          </ITButton>
        </>
      }
      loading={plans === null && !error}
      error={error || null}
      onRetry={load}
    >
      <Card bodyClassName="p-0">
        {rows.length === 0 ? (
          <Empty title="No hay planes aquí" description="Crea uno y asígnalo a tus clientes desde su detalle." />
        ) : (
          <>
            <div className="hidden md:block">
              <TableWrap className="min-w-[680px]">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800">
                    <Th className="pl-5">Plan</Th>
                    <Th>Cobro</Th>
                    <Th className="text-right">Precio</Th>
                    <Th>Incluye</Th>
                    <Th className="text-right">Clientes</Th>
                    <Th className="pr-4" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => (
                    <tr key={p.id} onClick={() => setForm(p)} className="cursor-pointer border-b border-slate-100 last:border-0 dark:border-slate-800">
                      <Td className="pl-5">
                        <span className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                          {p.name}
                          {!p.active && <ITBadget color="gray" label="Dado de baja" size="sm" />}
                        </span>
                        <span className="block text-xs text-slate-500 dark:text-slate-400">{p.productName}</span>
                      </Td>
                      <Td>
                        <BillingTypeBadge type={p.billingType} />
                      </Td>
                      <Td className="text-right">{price(p)}</Td>
                      <Td>{includes(p, productOf(p))}</Td>
                      <Td className="text-right tabular-nums">{p.clients ?? 0}</Td>
                      <Td className="pr-4 text-right">
                        <span onClick={(e) => e.stopPropagation()}>{menuOf(p)}</span>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </div>
            <ul className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
              {rows.map((p) => (
                <li key={p.id} className="flex items-center gap-2 px-4 py-3">
                  <button type="button" onClick={() => setForm(p)} className="min-w-0 flex-1 text-left">
                    <span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">{p.name}</span>
                    <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                      {[p.productName, `${p.clients ?? 0} cliente${p.clients === 1 ? "" : "s"}`, p.active ? null : "dado de baja"].filter(Boolean).join(" · ")}
                    </span>
                  </button>
                  <span className="text-right text-sm">{price(p)}</span>
                  {menuOf(p)}
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      {form && (
        <PlanDialog
          plan={form === "new" ? null : form}
          products={form === "new" ? activeProducts : products}
          productId={productFilter}
          onClose={() => setForm(null)}
          onSaved={(name) => {
            notify(form === "new" ? `${name} agregado` : `${name} actualizado`);
            setForm(null);
            load();
          }}
        />
      )}
    </Page>
  );
}

/** Alta y edición: pide solo lo que aplica al producto elegido. */
function PlanDialog({
  plan,
  products,
  productId,
  onClose,
  onSaved,
}: {
  plan: Plan | null;
  products: Product[];
  productId: string;
  onClose: () => void;
  onSaved: (name: string) => void;
}) {
  const notify = useNotify();
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({
    productId: plan?.productId ?? (products.some((p) => p.id === productId) ? productId : products.length === 1 ? products[0].id : ""),
    name: plan?.name ?? "",
    billingType: plan?.billingType ?? ("RECURRING" as BillingType),
    price: text(plan?.price),
    percent: text(plan?.commissionPercent),
    maxAmount: text(plan?.maxAmount),
    maxKitchens: plan ? text(plan.maxKitchens) : "1",
    maxWaiters: plan ? text(plan.maxWaiters) : "2",
  });
  const set = (key: keyof typeof f) => (e: { target: { value: unknown } }) => setF((prev) => ({ ...prev, [key]: String(e.target.value) }));

  const product = products.find((p) => p.id === f.productId);
  // Un plan que ya se cobra por comisión la conserva, aunque el producto ya no reporte ventas.
  const canCommission = !!product?.sales || plan?.billingType === "COMMISSION";
  const billingType = f.billingType === "COMMISSION" && !canCommission ? "RECURRING" : f.billingType;
  const commission = billingType === "COMMISSION";
  const restaurant = !!product?.restaurant;
  // Fuera de restaurantes el límite solo se muestra si el plan ya lo trae.
  const devices = !restaurant && plan?.maxKitchens != null;

  const invalid =
    !f.productId ||
    f.name.trim().length < 2 ||
    f.price === "" ||
    !(Number(f.price) >= 0) ||
    ((restaurant || devices) && limitInvalid(f.maxKitchens)) ||
    (restaurant && limitInvalid(f.maxWaiters)) ||
    (commission && (!(Number(f.percent) > 0 && Number(f.percent) <= 50) || (f.maxAmount !== "" && Number(f.maxAmount) < Number(f.price))));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (invalid) return;
    setBusy(true);
    const body: Omit<PlanBody, "productId"> = {
      name: f.name.trim(),
      billingType,
      price: Number(f.price),
      commissionPercent: commission ? Number(f.percent) : null,
      maxAmount: commission && f.maxAmount !== "" ? Number(f.maxAmount) : null,
      // Lo que no se muestra no se manda: al editar se queda como estaba.
      ...(restaurant || devices ? { maxKitchens: limitOf(f.maxKitchens) } : {}),
      ...(restaurant ? { maxWaiters: limitOf(f.maxWaiters) } : {}),
    };
    try {
      await (plan ? api("PATCH", `/plans/${plan.id}`, body) : api("POST", "/plans", { ...body, productId: f.productId }));
      onSaved(body.name);
    } catch (err) {
      notify(errorOf(err), "error");
      setBusy(false);
    }
  };

  return (
    <ITDialog isOpen onClose={onClose} title={plan ? `Editar ${plan.name}` : "Nuevo plan"} className="w-[min(94vw,520px)] max-h-[92dvh] overflow-y-auto">
      <form onSubmit={save} className="grid grid-cols-1 gap-4 sm:grid-cols-2" noValidate>
        {!plan && (
          <div className="sm:col-span-2">
            <ITSelect
              name="productId"
              label="Producto"
              placeholder="Elige un producto"
              required
              value={f.productId}
              options={products.map((p) => ({ value: p.id, label: p.name }))}
              onChange={set("productId")}
            />
          </div>
        )}
        <div className="sm:col-span-2">
          <ITInput name="name" label="Nombre del plan" value={f.name} onChange={set("name")} placeholder="Básico" required />
        </div>
        <div className="sm:col-span-2">
          <p className="axc-eyebrow mb-1.5 text-slate-600 dark:text-slate-300">¿Cómo se cobra?</p>
          <ITSegmentedControl
            options={[
              { value: "RECURRING", label: "Cada mes" },
              { value: "ONE_TIME", label: "Una vez" },
              ...(canCommission ? [{ value: "COMMISSION", label: "Comisión" }] : []),
            ]}
            value={billingType}
            onChange={(value) => setF({ ...f, billingType: value as BillingType })}
          />
        </div>
        <ITInput name="price" type="number" label={PRICE_LABEL[billingType]} value={f.price} onChange={set("price")} required />
        {commission && (
          <>
            <ITInput name="percent" type="number" label="Comisión (% de ventas)" value={f.percent} onChange={set("percent")} placeholder="3" required />
            <ITInput name="maxAmount" type="number" label="Tope al mes (opcional)" value={f.maxAmount} onChange={set("maxAmount")} placeholder="Sin tope" />
          </>
        )}
        {restaurant && (
          <>
            <ITInput name="maxKitchens" type="number" label="Teléfonos de cocina" value={f.maxKitchens} onChange={set("maxKitchens")} placeholder="Ilimitados" />
            <ITInput name="maxWaiters" type="number" label="Meseras a la vez" value={f.maxWaiters} onChange={set("maxWaiters")} placeholder="Ilimitadas" />
          </>
        )}
        {devices && <ITInput name="maxKitchens" type="number" label="Dispositivos" value={f.maxKitchens} onChange={set("maxKitchens")} placeholder="Ilimitados" />}
        {plan && (
          <p className="text-xs text-slate-500 sm:col-span-2 dark:text-slate-400">Los cobros ya registrados no cambian.</p>
        )}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <ITButton type="button" variant="outlined" color="gray" onClick={onClose}>
            Cancelar
          </ITButton>
          <ITButton type="submit" disabled={busy || invalid}>
            {busy ? "Guardando…" : plan ? "Guardar cambios" : "Crear plan"}
          </ITButton>
        </div>
      </form>
    </ITDialog>
  );
}
