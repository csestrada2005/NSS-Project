import {
  LayoutDashboard,
  FolderOpen,
  CreditCard,
  Hammer,
  Settings,
  LogOut,
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  Bell,
  Code2,
  Users,
  UsersRound,
  ShieldCheck,
  ListChecks,
  CalendarClock,
  MessagesSquare,
  Megaphone,
  Wallet,
  Zap,
  Building2,
  Sparkles,
  UserCheck,
  ClipboardList,
  History,
  AlertTriangle,
  Globe,
} from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAuth } from "@/contexts/AuthContext";
import { useState, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useNotifications } from "@/hooks/useNotifications";
import { useGroupUnread } from "@/hooks/useGroupUnread";
import { AdminService } from "@/services/AdminService";
import { canAccess, canUseForge } from "@/utils/roleAccess";

export type Page =
  | "dashboard"
  | "leads"
  | "tasks"
  | "meetings"
  | "groups"
  | "my-projects"
  | "folders"
  | "rules"
  | "portal"
  | "content"
  | "finanzas"
  | "credits"
  | "office"
  | "analyst"
  | "audit"
  | "errors"
  | "sites"
  | "team"
  | "roles"
  | "clients"
  | "plans"
  | "proyectos"
  | "pagos"
  | "deals"
  | "forge"
  | "notifications"
  | "settings";

interface AppSidebarProps {
  open: boolean;
  onClose: () => void;
}

type NavGroupId = "general" | "comercial" | "operacion" | "admin";

interface NavItem {
  id: Page;
  label: Record<"es" | "en", string>;
  icon: React.ElementType;
  badge?: string;
}

const SOON: Page[] = [];

const NAV_BY_ID: Record<Page, NavItem> = {
  dashboard:     { id: "dashboard",     label: { es: "Resumen",          en: "Summary" },       icon: LayoutDashboard },
  portal:        { id: "portal",        label: { es: "Mi proyecto",      en: "My project" },    icon: FolderOpen },
  pagos:         { id: "pagos",         label: { es: "Pagos",            en: "Payments" },      icon: CreditCard },
  notifications: { id: "notifications", label: { es: "Notificaciones",   en: "Notifications" }, icon: Bell },
  tasks:         { id: "tasks",         label: { es: "Pendientes",       en: "Tasks" },         icon: ListChecks },
  meetings:      { id: "meetings",      label: { es: "Juntas",           en: "Meetings" },      icon: CalendarClock },
  groups:        { id: "groups",        label: { es: "Grupos",           en: "Groups" },        icon: MessagesSquare },
  office:        { id: "office",        label: { es: "Oficina",          en: "Office" },        icon: Building2 },
  leads:         { id: "leads",         label: { es: "Leads",            en: "Leads" },         icon: Users },
  deals:         { id: "deals",         label: { es: "Deals",            en: "Deals" },         icon: TrendingUp },
  clients:       { id: "clients",       label: { es: "Clientes",         en: "Clients" },       icon: UserCheck },
  plans:         { id: "plans",         label: { es: "Plan de clientes", en: "Client plans" },  icon: ClipboardList },
  proyectos:     { id: "proyectos",     label: { es: "Proyectos",        en: "Projects" },      icon: FolderOpen },
  "my-projects": { id: "my-projects",   label: { es: "Mis proyectos",    en: "My projects" },   icon: Code2 },
  content:       { id: "content",       label: { es: "Contenido",        en: "Content" },       icon: Megaphone },
  forge:         { id: "forge",         label: { es: "Forge",            en: "Forge" },         icon: Hammer },
  sites:         { id: "sites",         label: { es: "Sitios",           en: "Sites" },         icon: Globe },
  folders:       { id: "folders",       label: { es: "Carpetas",         en: "Folders" },       icon: FolderOpen },
  rules:         { id: "rules",         label: { es: "Reglas de Wyrd",   en: "Wyrd rules" },    icon: Code2 },
  finanzas:      { id: "finanzas",      label: { es: "Finanzas",         en: "Finance" },       icon: Wallet },
  credits:       { id: "credits",       label: { es: "Créditos",         en: "Credits" },       icon: Zap },
  analyst:       { id: "analyst",       label: { es: "Analista",         en: "Analyst" },       icon: Sparkles },
  team:          { id: "team",          label: { es: "Equipo",           en: "Team" },          icon: UsersRound },
  roles:         { id: "roles",         label: { es: "Roles",            en: "Roles" },         icon: ShieldCheck },
  audit:         { id: "audit",         label: { es: "Historial",        en: "History" },       icon: History },
  errors:        { id: "errors",        label: { es: "Errores",          en: "Errors" },        icon: AlertTriangle },
  settings:      { id: "settings",      label: { es: "Ajustes",          en: "Settings" },      icon: Settings },
};

// Orden lógico por área (UI1): el equipo navega por grupos; el cliente ve su flujo directo sin encabezados de relleno.
const TEAM_GROUPS: { id: NavGroupId; label: Record<"es" | "en", string>; items: Page[] }[] = [
  { id: "general",   label: { es: "General",        en: "General" },    items: ["dashboard", "tasks", "meetings", "groups", "office", "notifications"] },
  { id: "comercial", label: { es: "Comercial",      en: "Sales" },      items: ["leads", "deals", "clients", "plans"] },
  { id: "operacion", label: { es: "Operación",      en: "Operations" }, items: ["proyectos", "my-projects", "content", "forge", "sites", "folders", "rules"] },
  { id: "admin",     label: { es: "Administración", en: "Admin" },      items: ["finanzas", "pagos", "credits", "analyst", "team", "roles", "audit", "errors"] },
];

// Para el cliente (2A): cae directo al tablero de su proyecto en «/» (y /portal apunta al mismo).
const CLIENT_ITEMS: Page[] = ["portal", "pagos", "notifications"];

const ROLE_LABELS: Record<string, Record<"es" | "en", string>> = {
  admin: { es: "Admin", en: "Admin" },
  vendedor: { es: "Vendedor", en: "Sales" },
  dev: { es: "Dev", en: "Dev" },
  cliente: { es: "Cliente", en: "Client" },
  marketing: { es: "Marketing", en: "Marketing" },
  disenadora: { es: "Diseñadora", en: "Designer" },
  finanzas: { es: "Finanzas", en: "Finance" },
  socio: { es: "Socio", en: "Partner" },
};

const routeMapping: Record<Page, string> = {
  dashboard: "/",
  leads: "/leads",
  tasks: "/tasks",
  meetings: "/meetings",
  groups: "/groups",
  "my-projects": "/my-projects",
  folders: "/folders",
  rules: "/rules",
  portal: "/portal",
  content: "/content",
  finanzas: "/finanzas",
  credits: "/credits",
  office: "/office",
  analyst: "/analyst",
  audit: "/audit",
  errors: "/errors",
  sites: "/sites",
  team: "/team",
  roles: "/roles",
  clients: "/clients",
  plans: "/plans",
  proyectos: "/projects",
  pagos: "/finance",
  deals: "/deals",
  forge: "/forge",
  notifications: "/notifications",
  settings: "/settings",
};

const AppSidebar = ({ open, onClose }: AppSidebarProps) => {
  const { lang } = useLanguage();
  const { profile, signOut, isAdmin, isCliente } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [pendingApprovalCount, setPendingApprovalCount] = useState(0);
  const location = useLocation();
  const navigate = useNavigate();
  const { unreadCount } = useNotifications();
  const { total: groupsUnread } = useGroupUnread(!isCliente);

  // Fetch pending approval count for admins
  useEffect(() => {
    if (!isAdmin) return;
    // Por el servidor: un admin sólo puede leer su propia fila de profiles.
    const fetchCount = async () => {
      try {
        setPendingApprovalCount((await AdminService.getPendingUsers()).length);
      } catch (e) {
        console.error('[AppSidebar] pending count error:', e);
      }
    };
    fetchCount();
    const interval = setInterval(fetchCount, 30000);
    return () => clearInterval(interval);
  }, [isAdmin, location.pathname]);

  const sidebarWidth = collapsed ? 64 : 236;

  const displayName =
    profile?.full_name ?? (lang === "es" ? "Usuario" : "User");
  const roleKey = profile?.role ?? "dev";
  const roleLabel = ROLE_LABELS[roleKey]?.[lang] ?? roleKey;
  const initials = displayName
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const canShow = (id: Page): boolean => {
    if (id === "proyectos" && !isAdmin) return false;
    if (id === "pagos" && (isAdmin || profile?.role === "finanzas")) return false;
    if (id === "forge" && !canUseForge(profile?.role)) return false;
    if ((id === "team" || id === "roles" || id === "clients") && !isAdmin) return false;
    if (id === "my-projects" && profile?.role !== "dev") return false;
    if (id === "folders" && !isAdmin) return false;
    if (id === "rules" && !(isAdmin || profile?.role === "dev")) return false;
    if (id === "plans" && !(isAdmin || profile?.role === "vendedor")) return false;
    if (id === "portal" && !isCliente) return false;
    if (id === "credits" && !isAdmin) return false;
    if (id === "office" && isCliente) return false;
    if ((id === "analyst" || id === "audit" || id === "errors" || id === "sites") && !isAdmin) return false;
    if (id === "content" && !["admin", "marketing", "disenadora"].includes(profile?.role ?? "")) return false;
    return canAccess(profile?.role, routeMapping[id]);
  };

  const renderItem = (id: Page) => {
    const item = NAV_BY_ID[id];
    const path = isCliente && id === "portal" ? "/" : routeMapping[id];
    const active =
      isCliente && id === "portal"
        ? location.pathname === "/" || location.pathname.startsWith("/portal")
        : location.pathname === path ||
          (path !== "/" && location.pathname.startsWith(path));
    const isNotifications = id === "notifications";
    const badgeCount =
      id === "groups" ? groupsUnread
      : isNotifications ? unreadCount
      : id === "roles" ? pendingApprovalCount
      : 0;
    const showBadge = badgeCount > 0;

    return (
      <button
        key={id}
        onClick={() => {
          navigate(path);
          onClose();
        }}
        aria-current={active ? "page" : undefined}
        className={`relative w-full flex items-center gap-3 rounded-lg text-[13.5px] transition-colors duration-150 group ${collapsed ? "justify-center px-2 py-2.5" : "px-3 py-2"} ${
          active
            ? "bg-primary/12 text-foreground font-semibold before:content-[''] before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[2.5px] before:rounded-r before:bg-primary"
            : "text-muted-foreground hover:text-foreground hover:bg-accent/70 font-medium"
        } ${SOON.includes(id) ? "opacity-60" : ""}`}
        title={collapsed ? item.label[lang] : undefined}
      >
        <div className="relative shrink-0">
          <item.icon
            size={17}
            strokeWidth={active ? 2 : 1.6}
            className={active ? "text-primary" : "text-muted-foreground group-hover:text-foreground transition-colors"}
          />
          {showBadge && collapsed && (
            <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-primary" />
          )}
        </div>
        {!collapsed && <span className="flex-1 text-left truncate">{item.label[lang]}</span>}
        {!collapsed && SOON.includes(id) ? (
          <span className="ml-auto text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground">
            {lang === "es" ? "Pronto" : "Soon"}
          </span>
        ) : (
          !collapsed && item.badge && (
            <span className="ml-auto text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-primary/15 text-primary">
              {item.badge}
            </span>
          )
        )}
        {!collapsed && showBadge && (
          <span className="ml-auto min-w-[18px] h-[18px] flex items-center justify-center text-[11px] font-semibold rounded-full bg-primary text-primary-foreground px-1.5">
            {badgeCount > 99 ? "99+" : badgeCount}
          </span>
        )}
      </button>
    );
  };

  const visibleGroups = TEAM_GROUPS
    .map((g) => ({ ...g, visible: g.items.filter(canShow) }))
    .filter((g) => g.visible.length > 0);
  const visibleClientItems = CLIENT_ITEMS.filter(canShow);
  const showSettings = canShow("settings");

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 bg-black/60 z-40 lg:hidden backdrop-blur-sm"
          onClick={onClose}
        />
      )}
      <aside
        className={`fixed lg:static top-0 left-0 z-50 h-full flex flex-col transition-all duration-200 ease-in-out ${open ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}`}
        style={{
          width: sidebarWidth,
          backgroundColor: "hsl(var(--sidebar-background))",
          borderRight: "1px solid hsl(var(--sidebar-border))",
        }}
      >
        {/* Brand header (estilo nebustudio.com/como-trabajamos.html#panel) */}
        <div
          className="h-14 flex items-center justify-between px-3.5 shrink-0"
          style={{ borderBottom: "1px solid hsl(var(--sidebar-border))" }}
        >
          <button
            type="button"
            onClick={() => { navigate("/"); onClose(); }}
            className={`flex items-center gap-2.5 min-w-0 text-left ${collapsed ? "mx-auto" : ""}`}
            aria-label="Nebu Studio"
          >
            <span
              aria-hidden="true"
              className="w-6 h-6 shrink-0"
              style={{
                backgroundColor: "var(--nebu-owl, #D62828)",
                WebkitMask: 'url("/logo.png") center / contain no-repeat',
                mask: 'url("/logo.png") center / contain no-repeat',
              }}
            />
            {!collapsed && (
              <span className="text-[15px] font-semibold tracking-tight text-foreground truncate">
                Nebu<span className="text-primary">.</span> Studio
              </span>
            )}
          </button>
          {!collapsed && (
            <button
              onClick={() => setCollapsed(true)}
              className="hidden lg:flex p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
              aria-label={lang === "es" ? "Contraer menú" : "Collapse sidebar"}
            >
              <ChevronLeft size={15} />
            </button>
          )}
        </div>

        {collapsed && (
          <div className="hidden lg:flex justify-center pt-2">
            <button
              onClick={() => setCollapsed(false)}
              className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
              aria-label={lang === "es" ? "Expandir menú" : "Expand sidebar"}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        )}

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-0.5">
          {isCliente ? (
            <div className="space-y-0.5">
              {visibleClientItems.map(renderItem)}
            </div>
          ) : (
            visibleGroups.map((group, idx) => (
              <div key={group.id} className={idx > 0 ? "pt-3" : ""}>
                {!collapsed ? (
                  <p className="px-3 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/70 select-none">
                    {group.label[lang]}
                  </p>
                ) : (
                  idx > 0 && <div className="mx-2 mb-2 border-t border-border/70" />
                )}
                <div className="space-y-0.5">
                  {group.visible.map(renderItem)}
                </div>
              </div>
            ))
          )}
        </nav>

        {/* Settings pinned cleanly above footer */}
        {showSettings && (
          <div
            className="px-2.5 py-2 shrink-0"
            style={{ borderTop: "1px solid hsl(var(--sidebar-border))" }}
          >
            {renderItem("settings")}
          </div>
        )}

        {/* User footer */}
        <div
          className="px-3 py-3 shrink-0 space-y-2"
          style={{ borderTop: "1px solid hsl(var(--sidebar-border))" }}
        >
          {!collapsed ? (
            <>
              <div className="flex items-center gap-2.5 px-1">
                {profile?.avatar_url ? (
                  <img
                    src={profile.avatar_url}
                    alt={displayName}
                    className="w-8 h-8 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold bg-primary text-primary-foreground shrink-0">
                    {initials}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-semibold truncate text-foreground leading-tight">
                    {displayName}
                  </p>
                  <span className="text-[11px] font-medium text-muted-foreground">
                    {roleLabel}
                  </span>
                </div>
              </div>
              <button
                onClick={signOut}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
              >
                <LogOut size={14} />
                {lang === "es" ? "Cerrar sesión" : "Log out"}
              </button>
            </>
          ) : (
            <button
              onClick={signOut}
              className="w-full flex items-center justify-center py-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
              title={lang === "es" ? "Cerrar sesión" : "Log out"}
            >
              <LogOut size={16} />
            </button>
          )}
        </div>
      </aside>
    </>
  );
};

export default AppSidebar;
