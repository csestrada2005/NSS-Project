// Limpieza de proyectos de Vercel creados por Wyrd. Por defecto SOLO LISTA; borrar exige --confirm con la frase que imprime el propio script.
// Uso (Render → Shell, donde ya están las llaves):
//   node scripts/vercelCleanup.mjs
//   node scripts/vercelCleanup.mjs --confirm "BORRAR 7 PROYECTOS"
// Lee NEBU_STUDIO_VERCEL_TOKEN (o VERCEL_TOKEN) y VERCEL_TEAM_ID del entorno. Nunca imprime la llave.
import { runCleanup } from '../server/vercelCleanup.js';

const token = process.env.NEBU_STUDIO_VERCEL_TOKEN || process.env.VERCEL_TOKEN;
if (!token) { console.error('Falta NEBU_STUDIO_VERCEL_TOKEN (o VERCEL_TOKEN) en el entorno.'); process.exit(1); }
const i = process.argv.indexOf('--confirm');
const confirm = i > -1 ? process.argv[i + 1] : undefined;
const r = await runCleanup({ token, teamId: process.env.VERCEL_TEAM_ID, confirm });
process.exit(r.failed.length > 0 ? 2 : 0);
