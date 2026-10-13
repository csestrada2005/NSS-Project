import * as React from "react";
import type { WyrdOwl3DHandle, WyrdOwl3DProps, WyrdOwlPerchProps } from "./WyrdOwl3D";

// Búho 3D con carga diferida (2026-10-13): `three` pesa ~180 KB comprimido y
// no debe frenar la apertura del chat ni de la pantalla de generación. Mientras
// llega no se muestra nada (sin búho 2D: Samuel lo retiró).

const Owl3D = React.lazy(() => import("./WyrdOwl3D").then((m) => ({ default: m.WyrdOwl3D })));
const Perch = React.lazy(() => import("./WyrdOwl3D").then((m) => ({ default: m.WyrdOwlPerch })));

export const WyrdOwl = React.forwardRef<WyrdOwl3DHandle, WyrdOwl3DProps>(function WyrdOwl(props, ref) {
  return (
    <React.Suspense fallback={<div style={{ width: props.size ?? 220, height: props.size ?? 220 }} />}>
      <Owl3D ref={ref} {...props} />
    </React.Suspense>
  );
});

export const WyrdOwlPerch = React.forwardRef<WyrdOwl3DHandle, WyrdOwlPerchProps>(function WyrdOwlPerch(props, ref) {
  return (
    <React.Suspense fallback={null}>
      <Perch ref={ref} {...props} />
    </React.Suspense>
  );
});
