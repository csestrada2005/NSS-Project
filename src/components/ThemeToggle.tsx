import { Sun, Moon } from "lucide-react";
import { useTheme } from "@/contexts/ThemeContext";

// Mismo formato que el interruptor de idioma (EN/ES) de la barra superior.
export const ThemeToggle = ({ className, iconOnly }: { className?: string; iconOnly?: boolean }) => {
  const { theme, setTheme } = useTheme();
  const Icon = theme === "light" ? Sun : Moon;
  return (
    <button
      onClick={() => setTheme(theme === "light" ? "dark" : "light")}
      className={className ?? "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"}
      title={theme === "light" ? "Oscuro" : "Light"}
      aria-label={theme === "light" ? "Cambiar a tema oscuro" : "Cambiar a tema claro"}
    >
      <Icon size={14} />
      {!iconOnly && <span className="uppercase">{theme === "light" ? "Claro" : "Oscuro"}</span>}
    </button>
  );
};
