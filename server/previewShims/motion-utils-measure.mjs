// Revisión visual (2026-10-15): en las copias invisibles que mide Wyrd
// (window.__WYRD_MEASURE__), framer-motion salta sus animaciones y deja todo en
// su estado final, para medir títulos y bloques donde terminan y no a medio
// camino. En la vista previa normal el flag no existe y nada cambia.
export * from '../../node_modules/motion-utils/dist/es/index.mjs';
import { MotionGlobalConfig } from '../../node_modules/motion-utils/dist/es/index.mjs';

if (typeof window !== 'undefined' && window.__WYRD_MEASURE__) {
  MotionGlobalConfig.skipAnimations = true;
}
