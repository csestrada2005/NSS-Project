import * as React from "react";
import { WyrdOwlScene, WyrdOwlPerch as PerchController, type OwlState, type OwlColors, type OwlPulse, type PerchAlign } from "./wyrdOwlEngine";
import { useTheme } from "@/contexts/ThemeContext";
import { owlColorsFor } from "./owlTheme";

export type { OwlState, OwlPulse, PerchAlign } from "./wyrdOwlEngine";

export interface WyrdOwl3DHandle {
  /** "key" por cada tecla (escuchando) · "token" por cada fragmento del stream (respondiendo) */
  pulse(kind: OwlPulse): void;
}

export interface WyrdOwl3DProps {
  state?: OwlState;
  /** Lado del cuadro en px. El búho se encuadra solo (alas abiertas, Zzz y radar incluidos). */
  size?: number;
  glow?: boolean;
  /** null = transparente (para flotar sobre la UI). */
  background?: string | null;
  followPointer?: boolean;
  colors?: Partial<OwlColors>;
  /** Qué mostrar si no hay WebGL (recomendado: el búho 2D). */
  fallback?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  title?: string;
}

/**
 * Búho de Wyrd en 3D. Solo depende de `three`.
 *
 *   const owl = useWyrdOwl(phase);              // phase: "idle" | "reading" | "speaking" | "flying" | "success" | "error"
 *   <textarea onChange={(e) => { owl.onType(); setValue(e.target.value); }} />
 *   stream.on("chunk", owl.onToken);
 *   <WyrdOwl3D ref={owl.ref} state={owl.state} size={220} />
 */
export const WyrdOwl3D = React.forwardRef<WyrdOwl3DHandle, WyrdOwl3DProps>(function WyrdOwl3D(
  {
    state = "idle", size = 220, glow = true, background = null, followPointer = true,
    colors: colorsProp, fallback = null, className, style, title = "Búho de Wyrd",
  },
  ref,
) {
  const { theme } = useTheme();
  const colors = owlColorsFor(theme, colorsProp);
  const el = React.useRef<HTMLDivElement>(null);
  const sceneRef = React.useRef<WyrdOwlScene | null>(null);
  const stateRef = React.useRef(state);
  stateRef.current = state;
  const [failed, setFailed] = React.useState(false);
  const colorKey = JSON.stringify(colors ?? {});

  React.useImperativeHandle(ref, () => ({ pulse: (k) => sceneRef.current?.pulse(k) }), []);

  React.useEffect(() => {
    const node = el.current;
    if (!node) return;
    let scene: WyrdOwlScene;
    try {
      scene = new WyrdOwlScene(node, { glow, background, followPointer, colors });
    } catch {
      setFailed(true);
      return;
    }
    scene.setState(stateRef.current);
    sceneRef.current = scene;
    return () => {
      scene.dispose();
      sceneRef.current = null;
    };
    // colors se compara por valor vía colorKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [glow, background, followPointer, colorKey]);

  React.useEffect(() => {
    sceneRef.current?.setState(state);
  }, [state]);

  if (failed) return <>{fallback}</>;
  return (
    <div
      ref={el}
      role="img"
      aria-label={title}
      className={className}
      style={{ width: size, height: size, position: "relative", pointerEvents: "none", ...style }}
    />
  );
});

export interface WyrdOwlPerchProps {
  state: OwlState;
  /** Elemento del que se agarra: la tarjeta de turno, o la barra de texto si no hay tarjeta. */
  anchor: HTMLElement | null;
  /** Dónde se agarra del borde superior. Sugerido: "center" en la barra, "right" en la tarjeta. */
  align?: PerchAlign;
  /** false durante el peek (Ctrl+Espacio): se esconde y pausa el render. */
  visible?: boolean;
  size?: number;
  inset?: number;
  zIndex?: number;
  colors?: Partial<OwlColors>;
  /** Si no hay WebGL (p. ej. para volver a mostrar la cabeza 2D en la barra). */
  onUnsupported?: () => void;
}

/**
 * Búho agarrado al chat. Una sola capa flotante para toda la app.
 *
 *   const [card, setCard] = useState<HTMLElement | null>(null);   // ref de la tarjeta de turno
 *   const [bar, setBar] = useState<HTMLElement | null>(null);     // ref de la barra
 *   <WyrdOwlPerch ref={owl.ref} state={owl.state}
 *     anchor={card ?? bar} align={card ? "right" : "center"} visible={!peek} />
 */
export const WyrdOwlPerch = React.forwardRef<WyrdOwl3DHandle, WyrdOwlPerchProps>(function WyrdOwlPerch(
  { state, anchor, align = "right", visible = true, size = 150, inset = 44, zIndex = 60, colors: colorsProp, onUnsupported },
  ref,
) {
  const { theme } = useTheme();
  const colors = owlColorsFor(theme, colorsProp);
  const ctl = React.useRef<PerchController | null>(null);
  const latest = React.useRef({ state, anchor, align, visible });
  latest.current = { state, anchor, align, visible };
  const colorKey = JSON.stringify(colors ?? {});

  React.useImperativeHandle(ref, () => ({ pulse: (k) => ctl.current?.pulse(k) }), []);

  React.useEffect(() => {
    let p: PerchController;
    try {
      p = new PerchController({ size, inset, zIndex, colors, align: latest.current.align });
    } catch {
      onUnsupported?.();
      return;
    }
    const l = latest.current;
    p.setState(l.state);
    p.setAnchor(l.anchor, l.align);
    p.setVisible(l.visible);
    ctl.current = p;
    return () => {
      p.dispose();
      ctl.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size, inset, zIndex, colorKey]);

  React.useEffect(() => { ctl.current?.setState(state); }, [state]);
  React.useEffect(() => { ctl.current?.setAnchor(anchor, align); }, [anchor, align]);
  React.useEffect(() => { ctl.current?.setVisible(visible); }, [visible]);
  return null;
});

export default WyrdOwl3D;
