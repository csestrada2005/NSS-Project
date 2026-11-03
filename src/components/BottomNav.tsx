import { useNavigate, useLocation } from "react-router-dom";
import { LayoutDashboard, FolderOpen, CreditCard, Hammer, TrendingUp } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAuth } from "@/contexts/AuthContext";
import { canAccess, canUseForge } from "@/utils/roleAccess";

const navItems = [
  {
    id: "dashboard",
    label: { es: "Resumen", en: "Summary" },
    icon: LayoutDashboard,
    path: "/",
  },
  {
    id: "proyectos",
    label: { es: "Proyectos", en: "Projects" },
    icon: FolderOpen,
    path: "/projects",
  },
  {
    id: "pagos",
    label: { es: "Pagos", en: "Payments" },
    icon: CreditCard,
    path: "/finance",
  },
  {
    id: "deals",
    label: { es: "Deals", en: "Deals" },
    icon: TrendingUp,
    path: "/deals",
  },
  {
    id: "forge",
    label: { es: "Forge", en: "Forge" },
    icon: Hammer,
    path: "/forge",
  },
];

export const BottomNav = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { lang } = useLanguage();
  const { profile } = useAuth();
  // Mismas reglas que el menú lateral: cada rol ve sólo lo que puede abrir.
  const visible = navItems.filter((i) => (i.id === "forge" ? canUseForge(profile?.role) : canAccess(profile?.role, i.path)) && !(i.id === "pagos" && (profile?.role === "admin" || profile?.role === "finanzas")) && !(i.id === "proyectos" && profile?.role !== "admin"));

  return (
    <nav className="lg:hidden h-16 border-t border-border bg-background flex items-center justify-around px-2">
      {visible.map((item) => {
        const isActive =
          item.path === "/"
            ? location.pathname === "/"
            : location.pathname.startsWith(item.path);
        return (
          <button
            key={item.id}
            onClick={() => navigate(item.path)}
            className={`flex flex-col items-center justify-center gap-0.5 flex-1 py-1 transition-colors ${
              isActive ? "text-primary" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <item.icon size={20} strokeWidth={1.5} />
            <span className="text-xs font-medium">{item.label[lang]}</span>
          </button>
        );
      })}
    </nav>
  );
};
