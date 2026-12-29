import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ITBadget, ITButton, ITCheckbox, ITDialog, ITDropdownMenu, ITInput, ITSelect, ITText } from "@axzydev/axzy_ui_system";
import { LuPlus } from "react-icons/lu";
import {
  api,
  getIconSet,
  getMenuTemplate,
  listIconSets,
  listMenuTemplates,
  pngSrc,
  type GiroFeatures,
  type GiroTerms,
  type IconSetFull,
  type IconSetSummary,
  type MenuTemplateSummary,
  type Product,
} from "../api";
import { useNotify } from "../toast";
import { errorOf } from "../shared";
import { Card, Empty, Initials, Page } from "../ui";

const EMPTY = { key: "", name: "", description: "", restaurant: false, sales: false };
type Kind = { restaurant: boolean; sales: boolean };

/** Qué es el producto: decide qué campos se piden en sus planes y clientes. */
function KindFields({ value, onChange }: { value: Kind; onChange: (kind: Kind) => void }) {
  return (
    <div className="grid gap-2">
      <ITCheckbox
        name="restaurant"
        label="Es para restaurantes (cocina, meseras, menú e iconos)"
        checked={value.restaurant}
        onChange={(restaurant: boolean) => onChange({ restaurant, sales: restaurant || value.sales })}
      />
      <ITCheckbox
        name="sales"
        label="Su app reporta ventas (métricas y cobro por comisión)"
        checked={value.sales}
        onChange={(sales: boolean) => onChange({ ...value, sales })}
      />
    </div>
  );
}
/** Valores del selector de menú base que no son una plantilla. */
const KEEP = "__keep";
const NONE = "__none";

/** Lo que la app usa cuando el giro no dice nada: la taquería de siempre. */
const TERM_FIELDS: { key: keyof GiroTerms; label: string; placeholder: string }[] = [
  { key: "kitchenRole", label: "Quien prepara", placeholder: "Taquero" },
  { key: "waiterRole", label: "Quien toma la orden", placeholder: "Mesero" },
  { key: "item", label: "La pieza", placeholder: "Taco" },
  { key: "kitchen", label: "Dónde se prepara", placeholder: "Cocina" },
];
const FEATURE_FIELDS: { key: "mixes" | "meatColors" | "freeExtras"; label: string; hint: string }[] = [
  { key: "mixes", label: "Mixtos", hint: "Un producto con varias carnes (campechano)" },
  { key: "meatColors", label: "Color de carne", hint: "Barra de color por carne en el ticket" },
  { key: "freeExtras", label: "Extras sin costo", hint: "Cebollitas, chiles, salsas por persona" },
];

const COUNT_LINK =
  "hidden w-24 shrink-0 text-right text-[13.5px] tabular-nums text-slate-600 transition-colors hover:text-slate-900 hover:underline sm:block dark:text-slate-300 dark:hover:text-white";

export default function Products() {
  const navigate = useNavigate();
  const notify = useNotify();
  const [products, setProducts] = useState<Product[] | null>(null);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [keyTouched, setKeyTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [publishing, setPublishing] = useState<Product | null>(null);
  const [release, setRelease] = useState({ versionCode: "", versionName: "", url: "", notes: "" });
  const [iconSets, setIconSets] = useState<IconSetSummary[]>([]);
  const [previews, setPreviews] = useState<Record<string, IconSetFull>>({});
  const [editingGiro, setEditingGiro] = useState<Product | null>(null);
  const [giro, setGiro] = useState<Kind & { name: string; description: string; terms: GiroTerms; features: GiroFeatures; iconSetId: string; template: string }>({
    name: "",
    description: "",
    restaurant: false,
    sales: false,
    terms: {},
    features: {},
    iconSetId: "",
    template: KEEP,
  });
  const [templates, setTemplates] = useState<MenuTemplateSummary[]>([]);

  const load = useCallback(() => {
    setError("");
    api<Product[]>("GET", "/products")
      .then(setProducts)
      .catch((e) => setError(errorOf(e)));
  }, []);
  useEffect(load, [load]);

  // Vista previa: los primeros iconos (y el ícono de app) de cada set asignado.
  useEffect(() => {
    const ids = [...new Set((products ?? []).map((p) => p.iconSet?.id).filter((id): id is string => Boolean(id)))];
    ids.forEach((id) => {
      getIconSet(id, 6)
        .then((set) => setPreviews((prev) => ({ ...prev, [id]: set })))
        .catch(() => undefined);
    });
  }, [products]);

  const openGiro = (p: Product) => {
    setGiro({ name: p.name, description: p.description ?? "", restaurant: p.restaurant, sales: p.sales, terms: { ...(p.terms ?? {}) }, features: { ...(p.features ?? {}) }, iconSetId: p.iconSet?.id ?? "", template: KEEP });
    setEditingGiro(p);
    listIconSets().then(setIconSets).catch(() => undefined);
    listMenuTemplates().then(setTemplates).catch(() => undefined);
  };

  const saveGiro = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingGiro) return;
    setBusy(true);
    try {
      const terms = Object.fromEntries(
        Object.entries(giro.terms)
          .map(([k, v]) => [k, (v ?? "").trim()])
          .filter(([, v]) => v !== "")
      );
      // Menú base: se deja como está, se quita o se copia de una plantilla (los clientes que ya existen no cambian).
      const template =
        giro.template === KEEP ? undefined : giro.template === NONE ? null : (await getMenuTemplate(giro.template)).data;
      // Las tres partes explícitas: una que falta, la app la toma como en la taquería (encendida).
      const features = {
        ...Object.fromEntries(FEATURE_FIELDS.map((f) => [f.key, giro.features[f.key] ?? true])),
        restaurant: giro.restaurant,
        sales: giro.sales,
      };
      await api("PATCH", `/products/${editingGiro.id}`, {
        name: giro.name.trim(),
        description: giro.description.trim(),
        features,
        ...(giro.restaurant ? { terms, iconSetId: giro.iconSetId || null, template } : {}),
      });
      notify(`${giro.name.trim()} actualizado`);
      setEditingGiro(null);
      load();
    } catch (err) {
      notify(errorOf(err), "error");
    } finally {
      setBusy(false);
    }
  };

  const keyFrom = (name: string) =>
    name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40);

  const openCreate = () => {
    setForm(EMPTY);
    setKeyTouched(false);
    setCreating(true);
  };

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { restaurant, sales, ...rest } = form;
      await api("POST", "/products", { ...rest, features: { restaurant, sales } });
      notify(`${form.name} agregado`);
      setCreating(false);
      setForm(EMPTY);
      setKeyTouched(false);
      load();
    } catch (err) {
      notify(errorOf(err), "error");
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (p: Product) => {
    try {
      await api("PATCH", `/products/${p.id}`, { active: !p.active });
      notify(p.active ? `${p.name} dado de baja` : `${p.name} reactivado`);
      load();
    } catch (err) {
      notify(errorOf(err), "error");
    }
  };

  const openPublish = (p: Product) => {
    const l = p.latestApp;
    setRelease({
      versionCode: l ? String(l.versionCode + 1) : "",
      versionName: l?.versionName ?? "",
      url: l?.url ?? "",
      notes: "",
    });
    setPublishing(p);
  };

  const saveRelease = async (latestApp: Product["latestApp"]) => {
    if (!publishing) return;
    setBusy(true);
    try {
      await api("PATCH", `/products/${publishing.id}`, { latestApp });
      notify(latestApp ? `Versión ${latestApp.versionName} publicada: las apps avisarán` : "Aviso de versión quitado");
      setPublishing(null);
      load();
    } catch (err) {
      notify(errorOf(err), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page
      title="Productos"
      actions={
        <ITButton icon={<LuPlus size={15} />} onClick={openCreate}>
          Nuevo producto
        </ITButton>
      }
      loading={products === null && !error}
      error={error || null}
      onRetry={load}
    >
      {products && products.length === 0 ? (
        <Card>
          <Empty
            title="Todavía no hay productos"
            description="Da de alta el primero para poder venderlo y crearle planes."
            action={<ITButton onClick={openCreate}>Nuevo producto</ITButton>}
          />
        </Card>
      ) : (
        <Card bodyClassName="p-0">
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {(products ?? []).map((p) => {
              const icon = p.iconSet && (previews[p.iconSet.id]?.appIcon ?? previews[p.iconSet.id]?.icons[0]?.png);
              return (
                <li key={p.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                  {icon ? (
                    <img src={pngSrc(icon)} alt="" width={36} height={36} className="h-9 w-9 shrink-0 rounded-lg" />
                  ) : (
                    <Initials name={p.name} />
                  )}
                  <button type="button" onClick={() => openGiro(p)} className="min-w-0 flex-1 text-left">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-[14.5px] font-semibold text-slate-900 dark:text-white">{p.name}</span>
                      {!p.active && <ITBadget color="gray" label="Dado de baja" size="sm" />}
                    </span>
                    <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                      {[
                        p.restaurant ? "Restaurante" : p.sales ? "Reporta ventas" : "Sistema",
                        p.latestApp ? `app ${p.latestApp.versionName}` : null,
                        p.description,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </button>
                  <Link to={`/clientes?producto=${p.id}`} className={COUNT_LINK}>
                    {p.clients ?? 0} {p.clients === 1 ? "cliente" : "clientes"}
                  </Link>
                  <Link to={`/planes?producto=${p.id}`} className={COUNT_LINK}>
                    {p.plans ?? 0} {p.plans === 1 ? "plan" : "planes"}
                  </Link>
                  <ITDropdownMenu
                    triggerLabel={`Acciones de ${p.name}`}
                    items={[
                      { id: "edit", label: "Editar", onClick: () => openGiro(p) },
                      { id: "release", label: p.latestApp ? "Cambiar versión de la app" : "Publicar versión de la app", onClick: () => openPublish(p) },
                      { id: "clients", label: "Ver clientes", onClick: () => navigate(`/clientes?producto=${p.id}`) },
                      { id: "plans", label: "Ver planes", onClick: () => navigate(`/planes?producto=${p.id}`) },
                      { id: "toggle", label: p.active ? "Dar de baja" : "Reactivar", danger: p.active, divider: true, onClick: () => void toggle(p) },
                    ]}
                  />
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <ITDialog isOpen={creating} onClose={() => setCreating(false)} title="Nuevo producto" className="w-[min(94vw,600px)]">
        <form onSubmit={create} className="grid gap-4 sm:grid-cols-2" noValidate>
          <div className="sm:col-span-2">
            <ITInput
              name="name"
              label="Nombre"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value, key: keyTouched ? form.key : keyFrom(e.target.value) })}
              placeholder="App de taquerías"
              required
              autoFocus
            />
          </div>
          <div>
            <ITInput
              name="key"
              label="Clave"
              value={form.key}
              onChange={(e) => {
                setKeyTouched(true);
                setForm({ ...form, key: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "") });
              }}
              required
              className="font-mono"
              placeholder="TAQUERIA"
            />
            <ITText muted className="mt-1 block text-xs">La usan las apps; no se cambia después.</ITText>
          </div>
          <div className="flex items-end">
            <ITInput
              name="description"
              type="textarea"
              rows={3}
              label="Descripción (opcional)"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full"
            />
          </div>
          <div className="sm:col-span-2">
            <KindFields value={form} onChange={(kind) => setForm({ ...form, ...kind })} />
          </div>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <ITButton type="button" variant="outlined" color="gray" onClick={() => setCreating(false)}>
              Cancelar
            </ITButton>
            <ITButton type="submit" disabled={busy || form.name.trim().length < 2 || form.key.length < 2}>
              {busy ? "Guardando…" : "Crear producto"}
            </ITButton>
          </div>
        </form>
      </ITDialog>
      <ITDialog
        isOpen={editingGiro !== null}
        onClose={() => setEditingGiro(null)}
        title={`Editar ${editingGiro?.name ?? "producto"}`}
        className="w-[min(94vw,600px)] max-h-[92dvh] overflow-y-auto"
      >
        <form onSubmit={saveGiro} className="grid gap-5" noValidate>
          <div className="grid gap-3">
            <ITInput name="name" label="Nombre" value={giro.name} onChange={(e) => setGiro({ ...giro, name: e.target.value })} required />
            <ITInput name="description" label="Descripción (opcional)" value={giro.description} onChange={(e) => setGiro({ ...giro, description: e.target.value })} />
            <KindFields value={giro} onChange={(kind) => setGiro({ ...giro, ...kind })} />
          </div>
          {giro.restaurant && (
            <>
          <div>
            <ITText className="mb-1 block font-semibold">Palabras</ITText>
            <ITText muted className="mb-3 block text-xs">Lo que la app dice en pantalla. Vacío = como en la taquería.</ITText>
            <div className="grid gap-3 sm:grid-cols-2">
              {TERM_FIELDS.map((f) => (
                <ITInput
                  key={f.key}
                  name={f.key}
                  label={f.label}
                  value={giro.terms[f.key] ?? ""}
                  placeholder={f.placeholder}
                  onChange={(e) => setGiro({ ...giro, terms: { ...giro.terms, [f.key]: e.target.value.slice(0, 30) } })}
                />
              ))}
            </div>
          </div>
          <div>
            <ITText className="mb-2 block font-semibold">Partes que usa</ITText>
            <div className="grid gap-2">
              {FEATURE_FIELDS.map((f) => (
                <div key={f.key}>
                  <ITCheckbox
                    name={f.key}
                    label={f.label}
                    checked={giro.features[f.key] ?? true}
                    onChange={(v: boolean) => setGiro({ ...giro, features: { ...giro.features, [f.key]: v } })}
                  />
                  <ITText muted className="ml-7 block text-xs">{f.hint}</ITText>
                </div>
              ))}
            </div>
          </div>
          <ITSelect
            name="iconSetId"
            label="Set de iconos"
            value={giro.iconSetId}
            options={[{ value: "", label: "Sin set (iconos de taquería de la app)" }, ...iconSets.map((s) => ({ value: s.id, label: `${s.name} · ${s.icons} iconos` }))]}
            onChange={(e) => setGiro({ ...giro, iconSetId: e.target.value })}
          />
          <div>
            <ITSelect
              name="template"
              label="Menú base"
              value={giro.template}
              options={[
                {
                  value: KEEP,
                  label: editingGiro?.template ? `Dejar el actual (${editingGiro.template.products} productos)` : "Dejar sin menú base",
                },
                ...templates.map((t) => ({ value: t.key, label: `Plantilla ${t.name} · ${t.products} productos` })),
                ...(editingGiro?.template ? [{ value: NONE, label: "Quitar el menú base" }] : []),
              ]}
              onChange={(e) => setGiro({ ...giro, template: e.target.value })}
            />
            <ITText muted className="mt-1 block text-xs">
              Cada cliente nuevo de este giro arranca con una copia. Los clientes que ya existen no cambian.
            </ITText>
          </div>
            </>
          )}
          <div className="flex justify-end gap-2">
            <ITButton type="button" variant="outlined" color="gray" onClick={() => setEditingGiro(null)}>
              Cancelar
            </ITButton>
            <ITButton type="submit" disabled={busy || giro.name.trim().length < 2}>
              {busy ? "Guardando…" : "Guardar cambios"}
            </ITButton>
          </div>
        </form>
      </ITDialog>
      <ITDialog
        isOpen={publishing !== null}
        onClose={() => setPublishing(null)}
        title={`Publicar versión de ${publishing?.name ?? "la app"}`}
        className="w-[min(94vw,560px)]"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void saveRelease({
              versionCode: Number(release.versionCode),
              versionName: release.versionName.trim(),
              url: release.url.trim() || null,
              notes: release.notes.trim() || null,
            });
          }}
          className="grid gap-4 sm:grid-cols-2"
          noValidate
        >
          <ITInput
            name="versionName"
            label="Versión"
            value={release.versionName}
            onChange={(e) => setRelease({ ...release, versionName: e.target.value })}
            placeholder="1.3.0"
            required
          />
          <ITInput
            name="versionCode"
            type="number"
            label="Número de versión (versionCode)"
            value={release.versionCode}
            onChange={(e) => setRelease({ ...release, versionCode: e.target.value })}
            placeholder="6"
            required
          />
          <div className="sm:col-span-2">
            <ITInput
              name="url"
              label="Enlace de descarga"
              value={release.url}
              onChange={(e) => setRelease({ ...release, url: e.target.value })}
              placeholder="https://drive.google.com/…"
            />
          </div>
          <div className="sm:col-span-2">
            <ITInput
              name="notes"
              label="Qué trae (opcional)"
              value={release.notes}
              onChange={(e) => setRelease({ ...release, notes: e.target.value })}
              placeholder="Órdenes sin conexión y respaldo en la Central"
            />
          </div>
          <div className="sm:col-span-2">
            <ITText muted className="text-xs">
              El número es el <code>taqueria.versionCode</code> del APK. Las apps con uno menor muestran el aviso al revisar su licencia.
            </ITText>
          </div>
          <div className="flex flex-wrap justify-between gap-2 sm:col-span-2">
            {publishing?.latestApp ? (
              <ITButton type="button" variant="text" color="gray" disabled={busy} onClick={() => void saveRelease(null)}>
                Quitar aviso
              </ITButton>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <ITButton type="button" variant="outlined" color="gray" onClick={() => setPublishing(null)}>
                Cancelar
              </ITButton>
              <ITButton type="submit" disabled={busy || !(Number(release.versionCode) >= 1) || release.versionName.trim() === ""}>
                {busy ? "Guardando…" : "Publicar"}
              </ITButton>
            </div>
          </div>
        </form>
      </ITDialog>
    </Page>
  );
}
