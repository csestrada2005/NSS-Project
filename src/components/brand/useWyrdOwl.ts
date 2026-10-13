import * as React from "react";
import type { OwlState } from "./wyrdOwlEngine";
import type { WyrdOwl3DHandle } from "./WyrdOwl3D";

// Separado de WyrdOwl3D.tsx (2026-10-13): este archivo no importa `three`, así
// que el chat puede calcular el estado del búho sin descargar el 3D; el búho
// en sí llega con carga diferida (WyrdOwlLazy.tsx).

export type OwlPhase = Exclude<OwlState, "listening" | "sleeping">;

/**
 * Deriva el estado del búho:
 *  - la fase del sistema manda (buscando, leyendo, respondiendo, éxito, error);
 *  - si el sistema está en idle y el usuario teclea → "listening" (se apaga 1.2 s después de la última tecla);
 *  - sin actividad durante `sleepAfterMs` (60 s, Samuel 2026-10-13) → "sleeping".
 */
export function useWyrdOwl(phase: OwlPhase, { listenMs = 1200, sleepAfterMs = 60_000 } = {}) {
  const ref = React.useRef<WyrdOwl3DHandle>(null);
  const [typing, setTyping] = React.useState(false);
  const [asleep, setAsleep] = React.useState(false);
  const listenTimer = React.useRef<number | undefined>(undefined);
  const sleepTimer = React.useRef<number | undefined>(undefined);

  const wake = React.useCallback(() => {
    setAsleep(false);
    window.clearTimeout(sleepTimer.current);
    sleepTimer.current = window.setTimeout(() => setAsleep(true), sleepAfterMs);
  }, [sleepAfterMs]);

  const onType = React.useCallback(() => {
    wake();
    setTyping(true);
    ref.current?.pulse("key");
    window.clearTimeout(listenTimer.current);
    listenTimer.current = window.setTimeout(() => setTyping(false), listenMs);
  }, [listenMs, wake]);

  const onToken = React.useCallback(() => ref.current?.pulse("token"), []);

  React.useEffect(() => {
    wake();
  }, [phase, wake]);

  React.useEffect(
    () => () => {
      window.clearTimeout(listenTimer.current);
      window.clearTimeout(sleepTimer.current);
    },
    [],
  );

  const state: OwlState =
    phase !== "idle" ? phase : typing ? "listening" : asleep ? "sleeping" : "idle";
  return { ref, state, onType, onToken, wake };
}
