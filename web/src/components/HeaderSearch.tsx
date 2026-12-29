import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import { LuSearch, LuX } from "react-icons/lu";
import { api, type ClientSummary } from "../api";
import { StatusBadge } from "../shared";
import { Initials } from "../ui";

const MAX_RESULTS = 8;
const SHORTCUT = /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘K" : "Ctrl K";

/** Sin acentos ni mayúsculas: "tacos martin" encuentra "Tacos Martín". */
const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** Atajo ⌘K / Ctrl+K. Solo lo atiende el buscador que está visible en ese ancho. */
function useSearchShortcut(isVisible: () => boolean, onTrigger: () => void) {
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && isVisible()) {
        e.preventDefault();
        onTrigger();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
}

/**
 * Campo de búsqueda de clientes con su lista. En la barra la lista flota debajo
 * (`floating`); en el diálogo de celular va dentro del mismo panel.
 */
function ClientSearch({
  floating = false,
  inputRef,
  onDone,
}: {
  floating?: boolean;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onDone: () => void;
}) {
  const navigate = useNavigate();
  const listId = useId();
  const [clients, setClients] = useState<ClientSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  // Se pide en cada uso (al enfocar la barra o al abrir el diálogo), para que un
  // cliente recién dado de alta ya aparezca.
  const load = () => {
    setFailed(false);
    api<ClientSummary[]>("GET", "/clients")
      .then(setClients)
      .catch(() => setFailed(true));
  };

  useEffect(() => {
    if (!floating) load();
  }, [floating]);

  const results = useMemo(() => {
    const text = normalize(query.trim());
    return (clients ?? [])
      .filter((c) => [c.name, c.contactName, c.phone, c.email, c.product.name].some((v) => v && normalize(v).includes(text)))
      .slice(0, MAX_RESULTS);
  }, [query, clients]);

  const reset = () => {
    setQuery("");
    setActive(0);
    setOpen(false);
    onDone();
  };

  const go = (client: ClientSummary) => {
    navigate(`/clientes/${client.id}`);
    reset();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") return reset();
    if (results.length === 0) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((a) => (a + step + results.length) % results.length);
    } else if (e.key === "Enter" && (open || !floating) && results[active]) {
      e.preventDefault();
      go(results[active]);
    }
  };

  const message = failed && !clients
    ? "No se pudo cargar la lista de clientes. Vuelve a intentarlo."
    : !clients
      ? "Cargando clientes…"
      : results.length === 0
        ? query.trim()
          ? `Ningún cliente coincide con “${query.trim()}”`
          : "Todavía no hay clientes"
        : null;
  const optionId = (i: number) => `${listId}-${i}`;

  return (
    <div className="relative w-full">
      <div className={`group relative ${floating ? "" : "mr-12"}`}>
        <LuSearch
          size={16}
          aria-hidden
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400"
        />
        <input
          ref={inputRef}
          type="text"
          name="buscar-cliente"
          role="combobox"
          aria-label="Buscar cliente"
          aria-expanded={open && !message}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && !message ? optionId(active) : undefined}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="go"
          value={query}
          placeholder="Buscar cliente…"
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => {
            setOpen(true);
            if (floating) load();
          }}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          className={`w-full rounded-[10px] border border-slate-200 bg-slate-50 pl-9 text-slate-900 outline-none! transition-colors duration-150 placeholder:text-slate-500 hover:border-slate-300 focus:border-axzy-deep focus:bg-white focus:ring-3 focus:ring-axzy-deep/20 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-100 dark:placeholder:text-slate-400 dark:hover:border-slate-600 dark:focus:border-axzy-teal dark:focus:bg-slate-900 ${
            floating ? "h-10 pr-16 text-sm" : "h-11 pr-3 text-base"
          }`}
        />
        {floating && (
          <kbd
            aria-hidden
            className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded-[6px] border border-slate-200 bg-white px-1.5 py-0.5 font-sans text-xs text-slate-500 group-focus-within:hidden dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
          >
            {SHORTCUT}
          </kbd>
        )}
      </div>

      {(open || !floating) && (
        <div
          // El foco se queda en el campo al tocar la lista; si no, se cerraría antes del clic.
          onMouseDown={(e) => e.preventDefault()}
          className={
            floating
              ? "absolute inset-x-0 top-[calc(100%+8px)] z-50 overflow-hidden rounded-[14px] border border-slate-200 bg-white shadow-[0_8px_24px_rgba(15,23,42,0.08)] dark:border-slate-700 dark:bg-slate-900 dark:shadow-none"
              : "mt-2"
          }
        >
          <p role="status" className={message ? "px-4 py-3 text-sm text-slate-600 dark:text-slate-300" : "sr-only"}>
            {message ?? `${results.length} clientes`}
          </p>
          <ul
            id={listId}
            role="listbox"
            aria-label="Clientes"
            hidden={!!message}
            className={`overflow-y-auto overscroll-contain ${floating ? "max-h-[min(28rem,70vh)] p-1.5" : "max-h-[65dvh]"}`}
          >
            {results.map((c, i) => (
              <li
                key={c.id}
                id={optionId(i)}
                role="option"
                aria-selected={i === active}
                ref={i === active ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
                onMouseMove={() => i !== active && setActive(i)}
                onClick={() => go(c)}
                className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-1.5 ${
                  i === active ? "bg-slate-100 dark:bg-slate-800" : ""
                }`}
              >
                <Initials name={c.name} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-900 dark:text-white">{c.name}</span>
                  <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                    {[c.product.name, c.contactName].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {c.status !== "ACTIVE" && <StatusBadge status={c.status} />}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Buscador de la barra superior (desde `lg`). */
export function HeaderSearch() {
  const inputRef = useRef<HTMLInputElement>(null);
  useSearchShortcut(
    () => !!inputRef.current?.offsetParent,
    () => inputRef.current?.focus()
  );
  return <ClientSearch floating inputRef={inputRef} onDone={() => inputRef.current?.blur()} />;
}

/** En celular y tableta: un botón que abre el mismo buscador en un diálogo. */
export function HeaderSearchButton() {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    dialogRef.current?.showModal();
    inputRef.current?.focus();
  }, [open]);

  useSearchShortcut(
    () => !!buttonRef.current?.offsetParent,
    () => setOpen(true)
  );

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label="Buscar cliente"
        onClick={() => setOpen(true)}
        className="grid h-11 w-11 place-items-center rounded-[10px] text-slate-600 transition-colors duration-150 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
      >
        <LuSearch size={20} aria-hidden />
      </button>
      {open && (
        <dialog
          ref={dialogRef}
          aria-label="Buscar cliente"
          onClose={() => setOpen(false)}
          onClick={(e) => e.target === e.currentTarget && setOpen(false)}
          className="mx-auto mt-3 mb-auto w-[calc(100%-24px)] max-w-xl rounded-2xl bg-white p-0 backdrop:bg-slate-900/40 dark:bg-slate-900"
        >
          <div className="relative p-3">
            <ClientSearch inputRef={inputRef} onDone={() => setOpen(false)} />
            <button
              type="button"
              aria-label="Cerrar buscador"
              onClick={() => setOpen(false)}
              className="absolute right-3 top-3 grid h-11 w-11 place-items-center rounded-[10px] text-slate-600 transition-colors duration-150 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <LuX size={20} aria-hidden />
            </button>
          </div>
        </dialog>
      )}
    </>
  );
}
