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

import { canAccess, canUseForge } from "@/utils/roleAccess";
import { ImpersonationSwitch } from "@/components/ImpersonationSwitch";

interface NavItem {
  id: Page;
  label: Record<"es" | "en", string>;
  icon: React.ElementType;
  badge?: string;
}

// Pantallas que existen pero no están en el plan actual del CRM (ver CRM.md, «will be soon»): visibles, atenuadas y con etiqueta.
const SOON: Page[] = [];

const navItems: NavItem[] = [
  {
    id: "dashboard",
    label: { es: "Resumen", en: "Summary" },
    icon: LayoutDashboard,
  },
  {
    id: "leads",
    label: { es: "Leads", en: "Leads" },
    icon: Users,
  },
  {
    id: "groups",
    label: { es: "Grupos", en: "Groups" },
    icon: MessagesSquare,
  },
  {
    id: "my-projects",
    label: { es: "Mis proyectos", en: "My projects" },
    icon: Code2,
  },
  {
    id: "folders",
    label: { es: "Carpetas", en: "Folders" },
    icon: FolderOpen,
  },
  {
    id: "rules",
    label: { es: "Reglas de Wyrd", en: "Wyrd rules" },
    icon: Code2,
  },
  {
    id: "portal",
    label: { es: "Mi proyecto", en: "My project" },
    icon: FolderOpen,
  },
  {
    id: "content",
    label: { es: "Contenido", en: "Content" },
    icon: Megaphone,
  },
  {
    id: "finanzas",
    label: { es: "Finanzas", en: "Finance" },
    icon: Wallet,
  },
  {
    id: "credits",
    label: { es: "Créditos", en: "Credits" },
    icon: Zap,
  },
  {
    id: "office",
    label: { es: "Oficina", en: "Office" },
    icon: Building2,
  },
  {
    id: "analyst",
    label: { es: "Analista", en: "Analyst" },
    icon: Sparkles,
  },
  {
    id: "audit",
    label: { es: "Historial", en: "History" },
    icon: History,
  },
  {
    id: "errors",
    label: { es: "Errores", en: "Errors" },
    icon: AlertTriangle,
  },
  {
    id: "sites",
    label: { es: "Sitios", en: "Sites" },
    icon: Globe,
  },
  {
    id: "tasks",
    label: { es: "Pendientes", en: "Tasks" },
    icon: ListChecks,
  },
  {
    id: "meetings",
    label: { es: "Juntas", en: "Meetings" },
    icon: CalendarClock,
  },
  {
    id: "team",
    label: { es: "Equipo", en: "Team" },
    icon: UsersRound,
  },
  {
    id: "plans",
    label: { es: "Plan de clientes", en: "Client plans" },
    icon: ClipboardList,
  },
  {
    id: "clients",
    label: { es: "Clientes", en: "Clients" },
    icon: UserCheck,
  },
  {
    id: "roles",
    label: { es: "Roles", en: "Roles" },
    icon: ShieldCheck,
  },
  {
    id: "proyectos",
    label: { es: "Proyectos", en: "Projects" },
    icon: FolderOpen,
  },
  {
    id: "pagos",
    label: { es: "Pagos", en: "Payments" },
    icon: CreditCard,
  },
  {
    id: "deals",
    label: { es: "Deals", en: "Deals" },
    icon: TrendingUp,
  },
  {
    id: "forge",
    label: { es: "Forge", en: "Forge" },
    icon: Hammer,
  },
  {
    id: "notifications",
    label: { es: "Notificaciones", en: "Notifications" },
    icon: Bell,
  },
  {
    id: "settings",
    label: { es: "Ajustes", en: "Settings" },
    icon: Settings,
  },
];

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
  }, [isAdmin, location.pathname]); // al salir de Approvals el número se refresca

  const sidebarWidth = collapsed ? 64 : 220;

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
          borderRight: "1px solid hsl(var(--border))",
        }}
      >
        {/* Logo + collapse */}
        <div
          className="h-14 flex items-center justify-between px-4 shrink-0"
          style={{ borderBottom: "1px solid hsl(var(--border))" }}
        >
          {!collapsed && (
            <span className="text-lg font-bold tracking-tight text-foreground">
              NEBU
            </span>
          )}
          {collapsed && (
            <span className="text-lg font-bold tracking-tight text-foreground mx-auto">
              N
            </span>
          )}
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="hidden lg:flex p-1 rounded-md text-muted-foreground hover:text-foreground transition-colors"
          >
            {collapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
          </button>
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto py-4 px-2.5 space-y-1">
          {[...navItems].sort((x, y) => (x.id === "settings" ? 1 : 0) - (y.id === "settings" ? 1 : 0) || x.label[lang].localeCompare(y.label[lang], lang)).map((item) => {   // alfabético en el idioma de la persona; Ajustes siempre al final
            if (item.id === "proyectos" && !isAdmin) return null; // los demás ven «Mis proyectos» / «Mi proyecto»
            if (item.id === "pagos" && (isAdmin || profile?.role === "finanzas")) return null; // para ellos Pagos vive dentro de Finanzas
            if (item.id === "forge" && !canUseForge(profile?.role)) return null;
            if ((item.id === "team" || item.id === "roles" || item.id === "clients") && !isAdmin) return null;
            if (item.id === "my-projects" && profile?.role !== "dev") return null;
            if (item.id === "folders" && !isAdmin) return null;
            if (item.id === "rules" && !(isAdmin || profile?.role === "dev")) return null;
            if (item.id === "plans" && !(isAdmin || profile?.role === "vendedor")) return null;
            if (item.id === "portal" && !isCliente) return null;
            if (item.id === "credits" && !isAdmin) return null;
            if (item.id === "office" && isCliente) return null;
            if ((item.id === "analyst" || item.id === "audit" || item.id === "errors" || item.id === "sites") && !isAdmin) return null;
            if (item.id === "content" && !["admin", "marketing", "disenadora"].includes(profile?.role ?? "")) return null;

            const path = routeMapping[item.id];
            if (!canAccess(profile?.role, path)) return null;
            const active =
              location.pathname === path ||
              (path !== "/" && location.pathname.startsWith(path));
            const isNotifications = item.id === "notifications";
            const badgeCount = item.id === "groups" ? groupsUnread : isNotifications ? unreadCount : item.id === "roles" ? pendingApprovalCount : 0;
            const showBadge = badgeCount > 0;

            return (
              <button
                key={item.id}
                onClick={() => {
                  navigate(path);
                  onClose();
                }}
                className={`w-full flex items-center gap-3 rounded-lg text-[13px] transition-all duration-150 group ${collapsed ? "justify-center px-2 py-2.5" : "px-3 py-2.5"} ${active ? "bg-primary/10 text-primary font-medium" : "text-muted-foreground hover:text-primary hover:bg-primary/10"} ${SOON.includes(item.id) ? "opacity-60" : ""}`}
                title={collapsed ? item.label[lang] : undefined}
              >
                <div className="relative shrink-0">
                  <item.icon size={18} strokeWidth={active ? 2 : 1.5} />
                  {showBadge && collapsed && (
                    <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-primary" />
                  )}
                </div>
                {!collapsed && <span className="flex-1 text-left">{item.label[lang]}</span>}
                {!collapsed && SOON.includes(item.id) ? (
                  <span className="ml-auto text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground">
                    {lang === "es" ? "Pronto" : "Soon"}
                  </span>
                ) : (
                  !collapsed && item.badge && (
                    <span className="ml-auto text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-primary/15 text-primary">
                      {item.badge}
                    </span>
                  )
                )}
                {!collapsed && showBadge && (
                  <span className="ml-auto min-w-[18px] h-[18px] flex items-center justify-center text-xs font-bold rounded-full bg-primary text-primary-foreground px-1">
                    {badgeCount > 99 ? "99+" : badgeCount}
                  </span>
                )}
              </button>
            );
          })}

        </nav>

        {/* User footer */}
        <div
          className="px-3 py-3 shrink-0 space-y-2"
          style={{ borderTop: "1px solid hsl(var(--border))" }}
        >
          {!collapsed ? (
            <>
              <div className="flex items-center gap-3 px-1">
                {profile?.avatar_url ? (
                  <img
                    src={profile.avatar_url}
                    alt={displayName}
                    className="w-8 h-8 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold bg-primary/10 text-primary">
                    {initials}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium truncate text-foreground">
                    {displayName}
                  </p>
                  <span className="text-xs font-medium text-muted-foreground">
                    {roleLabel}
                  </span>
                </div>
              </div>
              <ImpersonationSwitch />
              <button
                onClick={signOut}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-muted-foreground hover:text-primary hover:bg-primary/5 transition-colors"
              >
                <LogOut size={14} />
                {lang === "es" ? "Cerrar sesión" : "Log out"}
              </button>
            </>
          ) : (
            <button
              onClick={signOut}
              className="w-full flex items-center justify-center py-2 rounded-lg text-muted-foreground hover:text-primary transition-colors"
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
