// IP del visitante. X-Forwarded-For lo puede escribir cualquiera al principio; sólo son de fiar los últimos valores, los que agregan
// nuestros propios intermediarios. `hops` = cuántos hay delante de la app (1 = sólo Render, como antes). Cuenta desde la derecha.
export function clientIpFrom(req, hops = 1) {
  const list = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!list.length) return String(req.socket?.remoteAddress ?? '');
  return list[Math.max(0, list.length - hops)];
}

export const trustedHops = () => Math.max(1, parseInt(process.env.TRUSTED_PROXY_HOPS ?? '', 10) || 1);
export const clientIp = (req) => clientIpFrom(req, trustedHops());
