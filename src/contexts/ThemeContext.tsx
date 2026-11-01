import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

// Tema del CRM (Nebu Studio): claro por defecto, igual que la landing. Sólo mueve `data-theme` en <html>; los estilos
// que lo leen cuelgan de `.nebu-crm` (ver index.css), así que Wyrd no cambia.
export type Theme = "light" | "dark";

const KEY = "nebu-theme";

const read = (): Theme => {
  try {
    return localStorage.getItem(KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
};

interface ThemeContextType {
  theme: Theme;
  setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextType>({ theme: "light", setTheme: () => {} });

export const ThemeProvider = ({ children }: { children: ReactNode }) => {
  const [theme, setTheme] = useState<Theme>(read);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      /* sin almacenamiento (ventana privada): el tema vale sólo para esta sesión */
    }
  }, [theme]);

  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>;
};

export const useTheme = () => useContext(ThemeContext);
