import {
  LayoutDashboard,
  FolderOpen,
  CreditCard,
  BarChart3,
  Bot,
  Settings,
  LogOut,
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  Bell,
  Shield,
  Code2,
  FileText,
  Users,
  UsersRound,
  ShieldCheck,
  ListChecks,
  MessagesSquare,
  Megaphone,
  Wallet,
  Zap,
  Building2,
  Sparkles,
} from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAuth } from "@/contexts/AuthContext";
import { useState, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useNotifications } from "@/hooks/useNotifications";
import { useGroupUnread } from "@/hooks/useGroupUnread";
import { useViewMode } from "@/contexts/ViewModeContext";
import { UserApprovalPanel } from "@/components/admin/UserApprovalPanel";
import { AdminService } from "@/services/AdminService";

export type Page =
  | "dashboard"
  | "leads"
  | "tasks"
  | "groups"
  | "my-projects"
  | "portal"
  | "content"
  | "finanzas"
  | "credits"
  | "office"
  | "analyst"
  | "team"
  | "roles"
  | "proyectos"
  | "pagos"
  | "deals"
  | "metricas"
  | "ai-studio"
  | "notifications"
  | "settings"
  | "proposals";

interface AppSidebarProps {
  open: boolean;
  onClose: () => void;
}

import { canAccess } from "@/utils/roleAccess";

interface NavItem {
  id: Page;
  label: Record<"es" | "en", string>;
  icon: React.ElementType;
  badge?: string;
}

// Pantallas que existen pero no están en el plan actual del CRM (ver CRM.md, «will be soon»): visibles, atenuadas y con etiqueta.
const SOON: Page[] = ["metricas", "ai-studio"];

const navItems: NavItem[] = [
  {
    id: "dashboard",
    label: { es: "Dashboard", en: "Dashboard" },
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
    id: "tasks",
    label: { es: "Pendientes", en: "Tasks" },
    icon: ListChecks,
  },
  {
    id: "team",
    label: { es: "Equipo", en: "Team" },
    icon: UsersRound,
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
    label: { es: "Pipeline", en: "Pipeline" },
    icon: TrendingUp,
  },
  {
    id: "metricas",
    label: { es: "Métricas", en: "Metrics" },
    icon: BarChart3,
  },
  {
    id: "ai-studio",
    label: { es: "AI Studio", en: "AI Studio" },
    icon: Bot,
    badge: "AI",
  },
  {
    id: "notifications",
    label: { es: "Notificaciones", en: "Notifications" },
    icon: Bell,
  },
  {
    id: "proposals",
    label: { es: "Propuestas", en: "Proposals" },
    icon: FileText,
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
  groups: "/groups",
  "my-projects": "/my-projects",
  portal: "/portal",
  content: "/content",
  finanzas: "/finanzas",
  credits: "/credits",
  office: "/office",
  analyst: "/analyst",
  team: "/team",
  roles: "/roles",
  proyectos: "/projects",
  pagos: "/finance",
  deals: "/deals",
  metricas: "/metrics",
  "ai-studio": "/ai-studio",
  notifications: "/notifications",
  proposals: "/proposals",
  settings: "/settings",
};

const AppSidebar = ({ open, onClose }: AppSidebarProps) => {
  const { lang } = useLanguage();
  const { profile, signOut, isAdmin, isCliente } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [approvalPanelOpen, setApprovalPanelOpen] = useState(false);
  const [pendingApprovalCount, setPendingApprovalCount] = useState(0);
  const location = useLocation();
  const navigate = useNavigate();
  const { unreadCount } = useNotifications();
  const { total: groupsUnread } = useGroupUnread(!isCliente);
  const { viewMode, setViewMode } = useViewMode();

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
  }, [isAdmin]);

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
          {navItems.map((item) => {
            if (item.id === "proposals" && !isCliente) return null;
            if ((item.id === "team" || item.id === "roles") && !isAdmin) return null;
            if (item.id === "my-projects" && profile?.role !== "dev") return null;
            if (item.id === "portal" && !isCliente) return null;
            if (item.id === "credits" && !isAdmin) return null;
            if (item.id === "office" && isCliente) return null;
            if (item.id === "analyst" && !isAdmin) return null;
            if (item.id === "content" && !["admin", "marketing", "disenadora"].includes(profile?.role ?? "")) return null;

            const path = routeMapping[item.id];
            if (!canAccess(profile?.role, path)) return null;
            const active =
              location.pathname === path ||
              (path !== "/" && location.pathname.startsWith(path));
            const isNotifications = item.id === "notifications";
            const badgeCount = item.id === "groups" ? groupsUnread : isNotifications ? unreadCount : 0;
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

          {/* Admin-only Approvals button */}
          {isAdmin && (
            <button
              onClick={() => setApprovalPanelOpen(true)}
              className={`w-full flex items-center gap-3 rounded-lg text-[13px] transition-all duration-150 ${collapsed ? "justify-center px-2 py-2.5" : "px-3 py-2.5"} text-muted-foreground hover:text-primary hover:bg-primary/10`}
              title={collapsed ? "Approvals" : undefined}
            >
              <div className="relative shrink-0">
                <Shield size={18} strokeWidth={1.5} />
                {pendingApprovalCount > 0 && collapsed && (
                  <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-red-500" />
                )}
              </div>
              {!collapsed && <span className="flex-1 text-left">Approvals</span>}
              {!collapsed && pendingApprovalCount > 0 && (
                <span className="ml-auto min-w-[18px] h-[18px] flex items-center justify-center text-xs font-bold rounded-full bg-red-500 text-white px-1">
                  {pendingApprovalCount > 99 ? "99+" : pendingApprovalCount}
                </span>
              )}
            </button>
          )}
        </nav>

        {/* Admin view toggle (only for admins) */}
        {isAdmin && !collapsed && (
          <div
            className="px-3 py-3 shrink-0"
            style={{ borderTop: "1px solid hsl(var(--border))" }}
          >
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground mb-2 px-1">
              View as
            </p>
            <div className="flex rounded-lg overflow-hidden border border-border">
              <button
                onClick={() => setViewMode('admin')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium transition-colors ${
                  viewMode === 'admin'
                    ? 'bg-primary/15 text-primary'
                    : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                }`}
              >
                <Shield size={13} />
                Admin
              </button>
              <button
                onClick={() => setViewMode('dev')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium transition-colors border-l border-border ${
                  viewMode === 'dev'
                    ? 'bg-primary/15 text-primary'
                    : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                }`}
              >
                <Code2 size={13} />
                Dev
              </button>
            </div>
          </div>
        )}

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

      {isAdmin && (
        <UserApprovalPanel
          open={approvalPanelOpen}
          onClose={() => {
            setApprovalPanelOpen(false);
            // Refresh count after panel closes
            AdminService.getPendingUsers()
              .then((users) => setPendingApprovalCount(users.length))
              .catch((e) => console.error('[AppSidebar] pending count error:', e));
          }}
        />
      )}
    </>
  );
};

export default AppSidebar;
