import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

// Tema del CRM (Nebu Studio): claro por defecto, igual que la landing. Sólo mueve `data-theme` en <html>; los estilos
// que lo leen cuelgan de `.nebu-crm` (ver index.css), así que Wyrd no cambia.
export type Theme = "light" | "dark";

const read = (key: string, fallback: Theme): Theme => {
  try {
    const v = localStorage.getItem(key);
    return v === "dark" || v === "light" ? v : fallback;
  } catch {
    return fallback;
  }
};

interface ThemeContextType {
  theme: Theme;
  setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextType>({ theme: "light", setTheme: () => {} });

// Una sola preferencia (`nebu-theme`) para el CRM y Wyrd: si uno está en oscuro, el otro también. Claro por defecto.
export const ThemeProvider = ({ children, storageKey = "nebu-theme", defaultTheme = "light" }: { children: ReactNode; storageKey?: string; defaultTheme?: Theme }) => {
  const [theme, setTheme] = useState<Theme>(() => read(storageKey, defaultTheme));

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(storageKey, theme);
    } catch {
      /* sin almacenamiento (ventana privada): el tema vale sólo para esta sesión */
    }
  }, [theme, storageKey]);

  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>;
};

export const useTheme = () => useContext(ThemeContext);
