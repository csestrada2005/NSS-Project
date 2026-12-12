import { Menu, ChevronRight, Globe, RefreshCw } from "lucide-react";
import { useState } from "react";
import { useLocation } from "react-router-dom";
import { useLanguage } from "@/contexts/LanguageContext";
import { ThemeToggle } from "@/components/ThemeToggle";

interface TopbarProps {
  onToggleSidebar: () => void;
  /** Vuelve a pedir los datos de la pantalla abierta (sin recargar la página). */
  onRefresh?: () => void;
}

const PAGE_NAMES: Record<string, Record<"en" | "es", string>> = {
  "/":              { en: "Summary",       es: "Resumen" },
  "/projects":      { en: "Projects",      es: "Proyectos" },
  "/my-projects":   { en: "My Projects",   es: "Mis Proyectos" },
  "/portal":        { en: "Client Portal", es: "Portal del Cliente" },
  "/finance":       { en: "Payments",      es: "Pagos" },
  "/finanzas":      { en: "Finance",       es: "Finanzas" },
  "/credits":       { en: "Credits",       es: "Créditos" },
  "/office":        { en: "Virtual Office", es: "Oficina Virtual" },
  "/analyst":       { en: "Analyst",       es: "Analista" },
  "/audit":         { en: "Change history", es: "Historial de cambios" },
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
  "/tasks":         { en: "Tasks",         es: "Tareas" },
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

  const pageName =
    PAGE_NAMES[/^\/deals\/[^/]+\/proposal$/.test(location.pathname) ? "/proposal" : location.pathname]?.[lang] ??
    (location.pathname.replace("/", "").replace(/-/g, " ") || "Resumen");

  return (
    <header className="h-14 border-b border-border bg-background flex items-center justify-between px-4 sticky top-0 z-30 shrink-0">
      <div className="flex items-center gap-3">
        <button
          onClick={onToggleSidebar}
          className="p-2 -ml-2 rounded-md hover:bg-accent text-muted-foreground hover:text-foreground transition-colors lg:hidden"
          aria-label="Toggle sidebar"
        >
          <Menu size={20} />
        </button>

        {/* Breadcrumb */}
        <nav className="flex items-center gap-1.5 text-sm">
          <span className="text-muted-foreground font-medium">NEBU</span>
          <ChevronRight size={14} className="text-muted-foreground" />
          <span className="font-semibold text-foreground">{pageName}</span>
        </nav>
      </div>

      <div className="flex items-center gap-1">
        {onRefresh && (
          <button
            onClick={() => { setSpinning(true); onRefresh(); setTimeout(() => setSpinning(false), 700); }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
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
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
          aria-label="Toggle language"
        >
          <Globe size={14} />
          <span className="uppercase">{lang}</span>
        </button>
      </div>
    </header>
  );
};
