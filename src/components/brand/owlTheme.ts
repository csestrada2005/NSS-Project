import type { OwlColors } from "./wyrdOwlEngine";
import type { Theme } from "@/contexts/ThemeContext";

/**
 * Colores del búho 3D de Wyrd según el tema (2026-11-02, Samuel):
 *  - claro: el búho de siempre (armadura casi negra con brillo rojo), que sobre el papel de la landing ya se ve bien;
 *  - oscuro: la regla «el negro se vuelve rojo»: armadura roja, líneas en rojo oscuro, el visor se queda negro, el brillo en rojo vivo
 *    y el acento (ojos, lectura, éxito) en blanco para que se siga leyendo. Probado con el render real sobre fondo negro.
 * Quien pase `colors` a mano manda sobre esto.
 */
export const OWL_COLORS_BY_THEME: Record<Theme, Partial<OwlColors>> = {
  light: {},
  dark: { armor: "#D62828", panel: "#7A1616", visor: "#050506", glow: "#FF2A3A", white: "#F4F4F7" },
};

export const owlColorsFor = (theme: Theme, override?: Partial<OwlColors>): Partial<OwlColors> => ({ ...OWL_COLORS_BY_THEME[theme], ...override });
