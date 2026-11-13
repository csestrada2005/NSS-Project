import type { Monaco } from '@monaco-editor/react';

// El editor de SQL (Monaco) no entiende variables CSS ni oklch: se leen los colores del sistema (papel y tinta, --np-*) ya resueltos
// y se le pasan como hex. Claro = papel con tinta; oscuro = negro con rojo y texto blanco. Se vuelve a aplicar al cambiar el tema.
export const WYRD_MONACO_THEME = 'wyrd';

interface Palette { paper: string; text: string; red: string; soft: string; muted: string }

const FALLBACK: { light: Palette; dark: Palette } = {
  light: { paper: '#f4f1ee', text: '#141414', red: '#d6282a', soft: '#6e6b68', muted: '#d9d5d1' },
  dark: { paper: '#0d0d0d', text: '#f6f3ef', red: '#d6282a', soft: '#c9c6c2', muted: '#2a1214' },
};

const isLight = () => document.documentElement.getAttribute('data-theme') === 'light';

/** Cualquier color CSS (oklch, rgb, hex…) → #rrggbb, usando el propio navegador. null si no puede (p. ej. sin canvas). */
export function cssColorToHex(color: string): string | null {
  try {
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    if (!ctx || !color) return null;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = '#000';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    if (a === 0) return null;
    return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
  } catch {
    return null;
  }
}

function readPalette(scope: HTMLElement | null): Palette {
  const base = FALLBACK[isLight() ? 'light' : 'dark'];
  if (!scope) return base;
  const probe = document.createElement('span');
  probe.style.display = 'none';
  scope.appendChild(probe);
  const read = (cssVar: string, fallback: string) => {
    probe.style.color = '';
    probe.style.color = `var(${cssVar})`;
    return cssColorToHex(getComputedStyle(probe).color) ?? fallback;
  };
  try {
    return {
      paper: read('--np-paper', base.paper), text: read('--np-text', base.text), red: read('--np-red', base.red),
      soft: read('--np-soft', base.soft), muted: read('--np-muted', base.muted),
    };
  } finally {
    probe.remove();
  }
}

/** Define (o redefine) el tema «wyrd» con los colores del sistema y lo activa. `scope`: un elemento dentro de la ventana (hereda las variables). */
export function applyWyrdTheme(monaco: Monaco, scope: HTMLElement | null) {
  const c = readPalette(scope);
  const strip = (hex: string) => hex.slice(1);
  monaco.editor.defineTheme(WYRD_MONACO_THEME, {
    base: isLight() ? 'vs' : 'vs-dark',
    inherit: true,
    rules: [
      { token: '', foreground: strip(c.text) },
      { token: 'keyword.sql', foreground: strip(c.red), fontStyle: 'bold' },
      { token: 'operator.sql', foreground: strip(c.red) },
      { token: 'number.sql', foreground: strip(c.red) },
      { token: 'string.sql', foreground: strip(c.text) },
      { token: 'comment.sql', foreground: strip(c.soft), fontStyle: 'italic' },
      { token: 'predefined.sql', foreground: strip(c.text), fontStyle: 'bold' },
    ],
    colors: {
      'editor.background': c.paper,
      'editor.foreground': c.text,
      'editorGutter.background': c.paper,
      'editorLineNumber.foreground': c.soft,
      'editorLineNumber.activeForeground': c.text,
      'editor.lineHighlightBackground': `${c.muted}88`,
      'editor.lineHighlightBorder': '#00000000',
      'editor.selectionBackground': `${c.red}44`,
      'editor.inactiveSelectionBackground': `${c.red}22`,
      'editorCursor.foreground': c.red,
      'editorIndentGuide.background1': c.muted,
      'editorWidget.background': c.paper,
      'editorWidget.border': c.muted,
      'scrollbarSlider.background': `${c.muted}aa`,
      'scrollbarSlider.hoverBackground': `${c.soft}88`,
    },
  });
  monaco.editor.setTheme(WYRD_MONACO_THEME);
}
