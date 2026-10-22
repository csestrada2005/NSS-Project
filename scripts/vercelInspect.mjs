/**
 * vercelInspect.mjs — qué archivos y qué configuración tiene un despliegue publicado (solo lectura).
 * Uso (Shell de Render, donde está el token):  node scripts/vercelInspect.mjs <host>.vercel.app
 * No imprime el token ni ninguna variable de entorno.
 */
const token = process.env.NEBU_STUDIO_VERCEL_TOKEN || process.env.VERCEL_TOKEN;
const team = process.env.VERCEL_TEAM_ID;
const host = (process.argv[2] || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
if (!token || !host) { console.error('Uso: node scripts/vercelInspect.mjs <host>.vercel.app (y el token en el entorno)'); process.exit(1); }

const api = (path) => {
  const u = new URL(path, 'https://api.vercel.com');
  if (team) u.searchParams.set('teamId', team);
  return fetch(u, { headers: { Authorization: `Bearer ${token}` } });
};

const dep = await api(`/v13/deployments/${host}`);
if (!dep.ok) { console.error('No se pudo leer el despliegue: HTTP ' + dep.status); process.exit(1); }
const d = await dep.json();
console.log('id:', d.id, '· estado:', d.readyState, '· creado:', d.createdAt ? new Date(d.createdAt).toISOString() : '?', '· target:', d.target);
console.log('projectSettings:', JSON.stringify(d.projectSettings ?? null));
console.log('routes:', JSON.stringify(d.routes ?? null), '· rewrites:', JSON.stringify(d.rewrites ?? null));

const files = await api(`/v6/deployments/${d.id}/files`);
if (!files.ok) { console.log('archivos: HTTP ' + files.status); process.exit(0); }
const tree = await files.json();
const names = (Array.isArray(tree) ? tree : []).map((f) => `${f.type === 'directory' ? '[dir] ' : ''}${f.name}`);
console.log('archivos de la raíz:', names.join(', '));
console.log('vercel.json en el despliegue:', names.includes('vercel.json') ? 'SÍ' : 'NO');
