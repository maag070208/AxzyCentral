import { useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { ITLayout, useITTheme, type ITNavigationItem } from "@axzydev/axzy_ui_system";
import { LuBoxes, LuChartColumn, LuLayoutDashboard, LuReceipt, LuUsers } from "react-icons/lu";
import { api, session, setUnauthorizedHandler, type Me } from "./api";
import { AxzyLoader } from "./AxzyLogo";
import { HeaderSearch, HeaderSearchButton } from "./components/HeaderSearch";
import PaymentCalendar from "./pages/Calendar";
import ClientDetail from "./pages/ClientDetail";
import ClientMenu from "./pages/ClientMenu";
import DigitalMenu from "./pages/DigitalMenu";
import Clients from "./pages/Clients";
import Cobros from "./pages/Cobros";
import Home from "./pages/Home";
import Login from "./pages/Login";
import MonthlyReport from "./pages/MonthlyReport";
import Invoices from "./pages/Invoices";
import Metrics from "./pages/Metrics";
import Plans from "./pages/Plans";
import Products from "./pages/Products";
import Icons from "./pages/Icons";
import { SECTIONS } from "./ui";

const NAV = [
  { id: "home", path: "/", label: "Inicio", icon: <LuLayoutDashboard size={18} /> },
  { id: "clients", path: "/clientes", label: "Clientes", icon: <LuUsers size={18} /> },
  { id: "billing", path: "/cobros", label: "Cobros y facturas", icon: <LuReceipt size={18} /> },
  { id: "metrics", path: "/metricas", label: "Métricas", icon: <LuChartColumn size={18} /> },
  { id: "catalog", path: "/productos", label: "Productos y planes", icon: <LuBoxes size={18} /> },
];

const BRAND = import.meta.env.BASE_URL;

export default function App() {
  const [token, setToken] = useState(session.get());
  const [me, setMe] = useState<Me | null>(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { resolvedTheme, setDarkModeMode } = useITTheme();
  const dark = resolvedTheme === "dark";

  const logout = () => {
    session.set(null);
    setToken(null);
    setMe(null);
  };

  useEffect(() => {
    setUnauthorizedHandler(logout);
  }, []);

  useEffect(() => {
    if (token) api<Me>("GET", "/auth/me").then(setMe).catch(() => undefined);
  }, [token]);

  if (!token) {
    return (
      <Login
        onLogin={(t) => {
          session.set(t);
          setToken(t);
        }}
      />
    );
  }
  if (!me) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--it-layout-bg)]">
        <AxzyLoader />
      </div>
    );
  }

  // El reporte mensual es una hoja para imprimir: va sin el menú de la consola.
  if (pathname.startsWith("/reporte")) return <MonthlyReport />;

  const toggleTheme = () => setDarkModeMode(dark ? "light" : "dark");

  const navigationItems: ITNavigationItem[] = NAV.map((item) => ({
    id: item.id,
    label: item.label,
    icon: item.icon,
    isActive:
      item.path === "/"
        ? pathname === "/"
        : (SECTIONS.find((tabs) => tabs[0].path === item.path) ?? [item]).some((tab) => pathname.startsWith(tab.path)),
    action: () => navigate(item.path),
  }));

  return (
    <ITLayout
      sidebarFullHeight
      contentClassName="max-w-none! m-0! p-0!"
      topBar={{
        logo: <img src={`${BRAND}brand/${dark ? "icon-white" : "icon-color"}.svg`} alt="axzydev" className="h-8 w-8" />,
        logoText: "Central",
        centerContent: <HeaderSearch />,
        children: <HeaderSearchButton />,
        userMenu: {
          userName: me.name,
          // Si el usuario es igual al nombre, repetirlo debajo no dice nada.
          userEmail: me.username.toLowerCase() === me.name.toLowerCase() ? "" : me.username,
          menuItems: [
            { label: dark ? "Modo claro" : "Modo oscuro", onClick: toggleTheme },
            { label: "Cerrar sesión", onClick: logout },
          ],
        },
      }}
      sidebar={{
        isCollapsed: false,
        navigationItems,
      }}
    >
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/clientes" element={<Clients />} />
        <Route path="/clientes/:id" element={<ClientDetail />} />
        <Route path="/clientes/:id/menu" element={<ClientMenu />} />
        <Route path="/clientes/:id/menu-digital" element={<DigitalMenu />} />
        <Route path="/metricas" element={<Metrics />} />
        <Route path="/cobros" element={<Cobros />} />
        <Route path="/facturas" element={<Invoices />} />
        <Route path="/calendario" element={<PaymentCalendar />} />
        <Route path="/productos" element={<Products />} />
        <Route path="/iconos" element={<Icons />} />
        <Route path="/planes" element={<Plans />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </ITLayout>
  );
}
