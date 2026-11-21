// Enlaces de archivos del CRM con NUESTRO dominio (los usan el navegador y server/fileProxy.js). Ver server/fileProxy.js.
export const FILE_BUCKETS = new Set(['client-files', 'transcripts', 'content-files', 'payment-proofs', 'group-chat-files']);

/** De una URL firmada de Supabase al enlace de nuestro dominio. Si no tiene la forma esperada se devuelve igual (nunca se rompe). */
export function ownFileUrl(signedUrl, origin) {
  try {
    const u = new URL(signedUrl);
    const m = /^\/storage\/v1\/object\/sign\/([^/]+)\/(.+)$/.exec(u.pathname);
    const token = u.searchParams.get('token');
    if (!m || !token || !FILE_BUCKETS.has(m[1])) return signedUrl;
    return `${origin}/api/file/${m[1]}/${m[2]}?token=${encodeURIComponent(token)}`;
  } catch { return signedUrl; }
}
