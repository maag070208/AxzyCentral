import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import { LuSearch } from "react-icons/lu";
import { api, type ClientSummary } from "../api";
import { StatusBadge } from "../shared";
import { Initials } from "../ui";

/**
 * Buscador de clientes global del header: desde cualquier pantalla se escribe un
 * nombre, contacto o teléfono y se salta al detalle del cliente. Carga la cartera
 * una vez y filtra en memoria; teclado con flechas, Enter y Escape.
 */
export default function HeaderSearch() {
  const navigate = useNavigate();
  const [clients, setClients] = useState<ClientSummary[]>([]);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<ClientSummary[]>("GET", "/clients")
      .then(setClients)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const results = useMemo(() => {
    const text = query.trim().toLowerCase();
    if (!text) return [];
    return clients
      .filter((c) =>
        [c.name, c.contactName, c.phone, c.email, c.product.name]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(text))
      )
      .slice(0, 8);
  }, [query, clients]);

  useEffect(() => setActive(0), [query]);

  const go = (client: ClientSummary) => {
    navigate(`/clientes/${client.id}`);
    setQuery("");
    setOpen(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      setOpen(false);
      return;
    }
    if (!open || results.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => (a + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (a - 1 + results.length) % results.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(results[active]);
    }
  };

  return (
    <div ref={boxRef} className="relative w-full">
      <div className="relative">
        <LuSearch size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder="Buscar cliente…"
          aria-label="Buscar cliente"
          className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-sky-300 focus:bg-white focus:ring-2 focus:ring-sky-100 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-700 dark:focus:bg-slate-900 dark:focus:ring-sky-950/60"
        />
      </div>

      {open && query.trim() && (
        <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">
          {results.length === 0 ? (
            <p className="px-3 py-3 text-sm text-slate-500 dark:text-slate-400">Sin clientes para “{query.trim()}”.</p>
          ) : (
            <ul className="max-h-80 overflow-y-auto py-1">
              {results.map((c, i) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onMouseEnter={() => setActive(i)}
                    onClick={() => go(c)}
                    className={`flex w-full items-center gap-3 px-3 py-2 text-left transition ${
                      i === active ? "bg-slate-100 dark:bg-slate-800" : "hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    }`}
                  >
                    <Initials name={c.name} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-semibold text-slate-900 dark:text-white">{c.name}</span>
                      <span className="block truncate text-[11.5px] text-slate-500 dark:text-slate-400">
                        {c.product.name}
                        {c.contactName ? ` · ${c.contactName}` : ""}
                      </span>
                    </span>
                    <StatusBadge status={c.status} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
