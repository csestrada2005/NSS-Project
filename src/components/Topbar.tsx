import { Menu, ChevronRight, Globe, RefreshCw } from "lucide-react";
import { useState } from "react";
import { useLocation } from "react-router-dom";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAuth } from "@/contexts/AuthContext";
import { ThemeToggle } from "@/components/ThemeToggle";

interface TopbarProps {
  onToggleSidebar: () => void;
  /** Vuelve a pedir los datos de la pantalla abierta (sin recargar la página). */
  onRefresh?: () => void;
}

const PAGE_NAMES: Record<string, Record<"en" | "es", string>> = {
  "/":              { en: "Summary",       es: "Resumen" },
  "/projects":      { en: "Projects",      es: "Proyectos" },
  "/my-projects":   { en: "My projects",   es: "Mis proyectos" },
  "/portal":        { en: "My project",    es: "Mi proyecto" },
  "/finance":       { en: "Payments",      es: "Pagos" },
  "/finanzas":      { en: "Finance",       es: "Finanzas" },
  "/credits":       { en: "Credits",       es: "Créditos" },
  "/office":        { en: "Office",        es: "Oficina" },
  "/analyst":       { en: "Analyst",       es: "Analista" },
  "/audit":         { en: "History",       es: "Historial" },
  "/errors":        { en: "Errors",        es: "Errores" },
  "/sites":         { en: "Sites",         es: "Sitios" },
  "/content":       { en: "Content",       es: "Contenido" },
  "/team":          { en: "Team",          es: "Equipo" },
  "/roles":         { en: "Roles",         es: "Roles" },
  "/clients":       { en: "Clients",       es: "Clientes" },
  "/plans":         { en: "Client plans",  es: "Plan de clientes" },
  "/proposal":      { en: "Proposal",      es: "Propuesta" },
  "/leads":         { en: "Leads",         es: "Leads" },
  "/deals":         { en: "Deals",         es: "Deals" },
  "/tasks":         { en: "Tasks",         es: "Pendientes" },
  "/groups":        { en: "Groups",        es: "Grupos" },
  "/notifications": { en: "Notifications", es: "Notificaciones" },
  "/forge":         { en: "Forge",         es: "Forge" },
  "/settings":      { en: "Settings",      es: "Ajustes" },
  "/contacts":      { en: "Contacts",      es: "Contactos" },
  "/meetings":      { en: "Meetings",      es: "Juntas" },
  "/folders":       { en: "Folders",       es: "Carpetas" },
  "/rules":         { en: "Wyrd rules",    es: "Reglas de Wyrd" },
  "/approvals":     { en: "Approvals",     es: "Aprobaciones" },
  "/proposals":     { en: "Proposals",     es: "Propuestas" },
};

export const Topbar = ({ onToggleSidebar, onRefresh }: TopbarProps) => {
  const [spinning, setSpinning] = useState(false);
  const location = useLocation();
  const { lang, setLang } = useLanguage();
  const { isCliente } = useAuth();

  const effectivePath = isCliente && location.pathname === "/" ? "/portal" : location.pathname;
  const pageName =
    PAGE_NAMES[/^\/deals\/[^/]+\/proposal$/.test(effectivePath) ? "/proposal" : effectivePath]?.[lang] ??
    (effectivePath.replace("/", "").replace(/-/g, " ") || "Resumen");

  return (
    <header className="h-14 border-b border-border bg-background/95 backdrop-blur-sm flex items-center justify-between px-4 md:px-6 sticky top-0 z-30 shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={onToggleSidebar}
          className="p-2 -ml-2 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground transition-colors lg:hidden"
          aria-label="Toggle sidebar"
        >
          <Menu size={19} />
        </button>

        {/* Breadcrumb */}
        <nav className="flex items-center gap-1.5 text-sm min-w-0" aria-label="Breadcrumb">
          <span className="text-muted-foreground font-medium tracking-[0.14em] text-[11px] uppercase shrink-0">
            NEBU STUDIO
          </span>
          <ChevronRight size={14} className="text-muted-foreground/60 shrink-0" />
          <span className="font-semibold text-foreground truncate">{pageName}</span>
        </nav>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        {onRefresh && (
          <button
            onClick={() => { setSpinning(true); onRefresh(); setTimeout(() => setSpinning(false), 700); }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
            aria-label={lang === "es" ? "Actualizar" : "Refresh"}
            title={lang === "es" ? "Actualizar los datos de esta pantalla" : "Refresh this screen's data"}
          >
            <RefreshCw size={14} className={spinning ? "animate-spin" : ""} />
            <span className="hidden sm:inline">{lang === "es" ? "Actualizar" : "Refresh"}</span>
          </button>
        )}
        <ThemeToggle />
        {/* Language toggle */}
        <button
          onClick={() => setLang(lang === "en" ? "es" : "en")}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
          aria-label="Toggle language"
        >
          <Globe size={14} />
          <span className="uppercase">{lang}</span>
        </button>
      </div>
    </header>
  );
};
