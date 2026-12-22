import express from 'express';

// Tope del cuerpo JSON por ruta (B1). Todo lo demás: 1 MB. Los archivos viajan en base64 (+33%), de ahí los números.
const DEFAULT = '1mb';
const P = '/api/projects/[^/]+';
const LIMITS = [
  [/^\/api\/client-error$/, '2kb'], // errores del navegador (B4)
  [new RegExp(`^${P}/static-(import|replace)/files$`), '14mb'], // 1 archivo de hasta 10 MB (STATIC_LIMITS.fileBytes)
  [new RegExp(`^${P}/favicon$`), '14mb'], // imagen de hasta 10 MB (MAX_IMAGE_BYTES)
  [new RegExp(`^${P}/site-icon$`), '1500kb'], // UX2: ícono de hasta 1 MB (ICON_MAX_BYTES)
  [new RegExp(`^${P}/assets$`), '28mb'], // documento de hasta 20 MB (MAX_DOCUMENT_BYTES)
  [new RegExp(`^${P}/static-files/add$`), '28mb'], // B-1: igual que assets (un PDF de hasta 20 MB)
  [new RegExp(`^${P}/static-files/write$`), '6mb'], // B-1: hasta 50 cambios con archivos completos
  [/^\/api\/public\/site\/[^/]+\/upload$/, '4300kb'], // 3 MB (SITE_LIMITS.maxUploadBytes)
  // shortcut: rutas que mandan el código completo de un proyecto de Wyrd; 10 MB sin haber medido el proyecto más grande, bajar si hay datos.
  [/^\/api\/(compile|typecheck|platform-check|chat-forge)$/, '10mb'],
  [/^\/api\/deploy\/[^/]+$/, '10mb'],
  [new RegExp(`^${P}/(pending-generation(/.*)?|security-check|edge-functions/deploy)$`), '10mb'],
];

export function limitFor(path) {
  return LIMITS.find(([re]) => re.test(path))?.[1] ?? DEFAULT;
}

const parsers = new Map();
/** Reemplaza a express.json({ limit }) global: elige el tope según la ruta. */
export function jsonBody(req, res, next) {
  const limit = limitFor(req.path);
  if (!parsers.has(limit)) parsers.set(limit, express.json({ limit }));
  return parsers.get(limit)(req, res, next);
}
