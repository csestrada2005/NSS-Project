import { Sun, Moon } from "lucide-react";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";

// Mismo formato que el interruptor de idioma (EN/ES) de la barra superior.
export const ThemeToggle = ({ className, iconOnly }: { className?: string; iconOnly?: boolean }) => {
  const { theme, setTheme } = useTheme();
  const { lang } = useLanguage();
  const isLight = theme === "light";
  const Icon = isLight ? Sun : Moon;
  const label = isLight
    ? (lang === "es" ? "Claro" : "Light")
    : (lang === "es" ? "Oscuro" : "Dark");

  return (
    <button
      onClick={() => setTheme(isLight ? "dark" : "light")}
      className={className ?? "flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"}
      title={isLight ? (lang === "es" ? "Cambiar a oscuro" : "Switch to dark") : (lang === "es" ? "Cambiar a claro" : "Switch to light")}
      aria-label={isLight ? "Cambiar a tema oscuro" : "Cambiar a tema claro"}
    >
      <Icon size={14} />
      {!iconOnly && <span className="uppercase">{label}</span>}
    </button>
  );
};
