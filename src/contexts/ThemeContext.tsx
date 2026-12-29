import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

// Tema del CRM y Wyrd (UI1): oscuro por defecto, igual que nebustudio.com.
// Sólo mueve `data-theme` en <html> y recuerda la elección en `nebu-theme`.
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

const ThemeContext = createContext<ThemeContextType>({ theme: "dark", setTheme: () => {} });

// Una sola preferencia (`nebu-theme`) para el CRM y Wyrd: si uno está en claro, el otro también. Oscuro por defecto.
export const ThemeProvider = ({ children, storageKey = "nebu-theme", defaultTheme = "dark" }: { children: ReactNode; storageKey?: string; defaultTheme?: Theme }) => {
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
