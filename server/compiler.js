import * as esbuild from 'esbuild';
import path from 'path';
import { fontLinksFromIndexHtml } from '../src/utils/deployTailwind.js';
import fs from 'fs';
import { fileURLToPath } from 'url';
import * as babelParser from '@babel/parser';
import _traverse from '@babel/traverse';

// @babel/traverse ships as CJS; under Node ESM the callable lands on .default.
const traverse = _traverse.default ?? _traverse;

// ---------------------------------------------------------------------------
// CAMBIO 1 — Compile-time data-oid instrumentation.
//
// The Visual editor needs a stable per-element handle on the preview DOM so a
// click can be resolved back to the exact JSX element it came from. That handle
// (`data-oid`) is born HERE, in the compiler, lives only in the bundle/DOM, and
// NEVER touches the persisted source (the strip-on-persist guard in
// useProjectFiles enforces the other half of that contract).
//
// The oid format is `{fileSlug}:{ordinal}` where fileSlug is the file's project
// path without its extension (e.g. "src/components/HeroSection") and ordinal is
// the 0-based index of the native element in document order within that file.
// Same source → same oids (deterministic), so a re-compile keeps handles stable.
//
// Only NATIVE HTML elements (lowercase tag: div, section, h1, img, button, …)
// are instrumented — a component tag (Uppercase) is not a DOM host, so the oid
// belongs to the native element it ultimately renders, never to the component.
//
// Robustness contract: the transform must never break valid JSX (spread props,
// self-closing tags, template-literal props, multiline tags) and must never
// tumble a compile. It works off the Babel AST and splices short attribute
// strings into the ORIGINAL source at exact byte offsets — no whole-file
// regeneration — so it inserts no newlines and error line numbers stay aligned
// with the source the model sees. Any parse/traverse failure is caught by the
// caller, which then compiles that file UNINSTRUMENTED and logs.
// ---------------------------------------------------------------------------

// Instrument a single source file. Returns { code, count } where count is the
// number of native elements that received a data-oid. Throws on any parse /
// traverse error — the caller is responsible for the uninstrumented fallback.
function instrumentSource(source, fileSlug) {
  const ast = babelParser.parse(source, {
    sourceType: 'module',
    // typescript + jsx cover every .tsx/.jsx form the projects emit.
    plugins: ['jsx', 'typescript'],
    errorRecovery: false,
  });

  // Collected edits over the ORIGINAL source, each { start, end, text }. Applied
  // back-to-front so earlier offsets stay valid as we splice.
  const edits = [];
  let ordinal = 0;
  // Revisión visual (2026-10-15): línea del fuente de cada oid, para que un
  // hallazgo medido en la página pintada llegue al archivo y la línea exactos.
  const lines = [];

  traverse(ast, {
    JSXOpeningElement(nodePath) {
      const nameNode = nodePath.node.name;
      // Only simple tag names. Member (Foo.Bar) and namespaced (svg:a) names are
      // never native DOM hosts we target, so skip them.
      if (!nameNode || nameNode.type !== 'JSXIdentifier') return;
      const tag = nameNode.name;
      // Components are Uppercase (or start with non-letter like React.Fragment
      // shorthands, already excluded above). Native HTML tags are lowercase.
      if (!/^[a-z]/.test(tag)) return;

      const oid = `${fileSlug}:${ordinal}`;
      ordinal += 1;
      lines.push(nodePath.node.loc?.start.line ?? null);

      // The compiler is the single authority: a legacy residual data-oid on the
      // element is replaced, not duplicated.
      const existing = nodePath.node.attributes.find(
        (a) =>
          a.type === 'JSXAttribute' &&
          a.name &&
          a.name.type === 'JSXIdentifier' &&
          a.name.name === 'data-oid'
      );

      if (existing) {
        edits.push({ start: existing.start, end: existing.end, text: `data-oid="${oid}"` });
      } else {
        // Insert right after the tag name: `<div` → `<div data-oid="…"`. Works
        // for self-closing, spread props, multiline and template-literal props
        // alike, because nothing after the tag name is touched.
        const insertPos = nameNode.end;
        edits.push({ start: insertPos, end: insertPos, text: ` data-oid="${oid}"` });
      }
    },
  });

  if (edits.length === 0) return { code: source, count: 0, lines };

  edits.sort((a, b) => b.start - a.start);
  let out = source;
  for (const e of edits) {
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
  }
  return { code: out, count: ordinal, lines };
}

// fileSlug = project path minus its extension. The oid encodes this slug; the
// compile response's oidMap resolves slug → full path for the consumer (PR-2).
function fileSlugFor(filePath) {
  const ext = path.posix.extname(filePath);
  return ext ? filePath.slice(0, -ext.length) : filePath;
}

// Denylist de Node.js builtins (con y sin prefijo "node:"). Son los únicos
// specifiers que el gate rechaza: no existen en el browser y no los puede
// resolver esm.sh. Todo lo demás pasa y se resuelve en compile (ALLOWED_DEPS/
// alias primero, plugin esm.sh como fallback).
const NODE_BUILTINS = new Set([
  'fs', 'path', 'http', 'https', 'net', 'os', 'crypto', 'child_process',
  'stream', 'zlib', 'url', 'util', 'buffer', 'events', 'worker_threads',
  'cluster', 'dns', 'tls', 'dgram'
]);

// Allowlist de deps que el preview puede importar
const ALLOWED_DEPS = {
  'react': 'react-preview',
  'react/jsx-runtime': 'react-preview/jsx-runtime',
  'react-dom': 'react-dom-preview',
  'react-dom/client': 'react-dom-preview/client',
  'react-router-dom': 'react-router-dom-preview',
  'lucide-react': 'lucide-react',
  'framer-motion': 'framer-motion',
  'motion-dom': 'motion-dom',
  'motion-utils': 'motion-utils',
  'clsx': 'clsx',
  'tailwind-merge': 'tailwind-merge',
  'scheduler': 'scheduler',
  'react-router-dom-preview': 'react-router-dom-preview',
  'react-router': 'react-router',
  '@remix-run/router': '@remix-run/router',
  '@supabase/supabase-js': '@supabase/supabase-js',
  '@supabase/auth-js': '@supabase/auth-js',
  '@supabase/postgrest-js': '@supabase/postgrest-js',
  '@supabase/realtime-js': '@supabase/realtime-js',
  '@supabase/storage-js': '@supabase/storage-js',
  '@supabase/functions-js': '@supabase/functions-js'
};

// Plugin que reescribe react-router-dom para sustituir BrowserRouter/HashRouter por MemoryRouter
// a nivel de import. Necesario porque el preview corre en un iframe sandbox sin allow-same-origin,
// donde window.history.pushState falla. MemoryRouter no toca window.history.
function routerShimPlugin() {
  const SHIM_NAMESPACE = 'router-shim';
  return {
    name: 'router-shim',
    setup(build) {
      // Interceptar cualquier import de 'react-router-dom' antes de que se resuelva al paquete real
      build.onResolve({ filter: /^react-router-dom$/ }, args => {
        return { path: 'react-router-dom-shim', namespace: SHIM_NAMESPACE };
      });

      // Servir el contenido del módulo virtual
      build.onLoad({ filter: /.*/, namespace: SHIM_NAMESPACE }, () => {
        return {
          contents: `
            import React from 'react';
            import { MemoryRouter, useNavigate, useLocation } from 'react-router-dom-preview';
            export * from 'react-router-dom-preview';

            // Puente de navegación: vive dentro del árbol de React del preview y
            // traduce postMessage({type:'navigate', path}) en navegación del
            // MemoryRouter, además de exponer window.__forgeNavigate para que el
            // interceptor de anchors del PREVIEW_CLIENT_SCRIPT pueda navegar.
            function NavigationBridge() {
              const navigate = useNavigate();
              const location = useLocation();
              React.useEffect(() => {
                window.__forgeNavigate = navigate;
                const onMessage = (e) => {
                  if (e.data?.type === 'navigate' && typeof e.data.path === 'string') {
                    navigate(e.data.path);
                  }
                };
                window.addEventListener('message', onMessage);
                return () => window.removeEventListener('message', onMessage);
              }, [navigate]);
              // Sincronización inversa (preview → panel): cada cambio de ruta dentro
              // del preview (Links del router, redirecciones, etc.) se notifica al
              // panel del Studio. Se emite también en el mount inicial para que el
              // panel arranque sincronizado con la ruta activa.
              React.useEffect(() => {
                window.parent.postMessage({ type: 'route-changed', path: location.pathname }, '*');
              }, [location.pathname]);
              return null;
            }

            // Sustituyen a BrowserRouter/HashRouter: montan MemoryRouter con el
            // NavigationBridge como primer hijo. Los exports nombrados explícitos
            // tienen prioridad sobre el 'export *' anterior.
            export function BrowserRouter({ children, ...props }) {
              return React.createElement(
                MemoryRouter,
                props,
                React.createElement(NavigationBridge),
                children
              );
            }
            export function HashRouter({ children, ...props }) {
              return React.createElement(
                MemoryRouter,
                props,
                React.createElement(NavigationBridge),
                children
              );
            }
          `,
          loader: 'js',
          resolveDir: process.cwd()
        };
      });
    }
  };
}

// Paquetes multi-archivo que se sirven desde node_modules CON sus subrutas
// (2026-10-16, Raw Paw): `date-fns` caía al CDN y bajaba cada locale suelto
// (453 descargas, ~9 s el primer compile). `date-fns`, `date-fns/locale`,
// `date-fns/locale/es`, `date-fns/format` → el .js ESM del paquete instalado;
// sus imports relativos internos los resuelve la guarda de procedencia de
// virtualFilesPlugin. Si la subruta no existe en disco, sigue al CDN como antes.
const LOCAL_MULTIFILE_PACKAGES = ['date-fns'];
function localPackagesPlugin() {
  const re = new RegExp(`^(${LOCAL_MULTIFILE_PACKAGES.map((p) => p.replace(/[-/]/g, '\\$&')).join('|')})(\\/[\\w./-]+)?$`);
  return {
    name: 'local-packages',
    setup(build) {
      build.onResolve({ filter: re }, (args) => {
        const m = re.exec(args.path);
        if (!m) return null;
        const root = localModule(`../node_modules/${m[1]}`);
        const file = m[2] ? path.join(root, m[2].replace(/\.js$/, '') + '.js') : path.join(root, 'index.js');
        try {
          if (fs.statSync(file).isFile()) return { path: file, sideEffects: false };
        } catch { /* no está: al CDN */ }
        return null;
      });
    },
  };
}

// Plugin de virtual file system: hace que esbuild lea archivos desde el filesObj.
// `oidMap` es un colector (slug → path completo) que se puebla por cada archivo
// .tsx/.jsx del proyecto que se instrumenta con éxito (CAMBIO 1/2).
function virtualFilesPlugin(files, oidMap, oidLines) {
  return {
    name: 'virtual-files',
    setup(build) {
      // Resolver imports relativos (./, ../) y alias @ contra el filesObj
      build.onResolve({ filter: /^[.@]/ }, args => {
        // Los relativos que vienen de dentro de un módulo esm.sh no son archivos
        // del proyecto — deben caer al plugin esm.sh, no al filesystem virtual.
        if (args.namespace === 'esmsh' || (args.importer && args.importer.startsWith('http')))
          return undefined;

        // Guarda de procedencia: un import relativo cuyo importer es un archivo
        // REAL en disco (namespace 'file' con ruta absoluta) NO pertenece al
        // proyecto virtual. Es el caso de un paquete aliaseado multi-archivo:
        // el barrel ESM de lucide-react (dist/esm/lucide-react.js) reexporta
        // desde ./icons/*.js — y, igual, el de framer-motion (dist/es/index.mjs)
        // reexporta desde ./components/**, ./render/** — que son archivos de
        // node_modules, no del filesObj. La guarda es genérica (cualquier import
        // relativo cuyo importer sea un archivo REAL en disco), así que cubre los
        // internos de framer-motion exactamente igual que los de lucide-react.
        // Se resuelve contra el disco y se sirve por el onLoad nativo de esbuild,
        // que así puede tree-shakear y empaquetar sólo los iconos importados.
        // El entrypoint (importer vacío) y los archivos del proyecto (namespace
        // 'virtual') NO entran aquí: su resolución contra el filesObj queda
        // byte-a-byte idéntica — la guarda sólo redirige lo que nunca fue virtual.
        // sideEffects:false: al resolver a mano nos saltamos la lectura del
        // package.json que hace el resolver nativo, así que reponemos la
        // marca para que el tree-shaking funcione. Sólo aplica a sub-módulos de
        // paquetes ESM aliaseados (todos side-effect-free por diseño; los demás
        // targets del ALIAS son de un solo archivo y nunca llegan hasta aquí).
        // Sólo imports RELATIVOS ('.'): un specifier con '@' es un paquete con
        // scope (p.ej. '@remix-run/router') o el alias '@/' del proyecto, nunca
        // una ruta de disco — esos siguen su camino habitual (alias / filesObj).
        if (args.path.startsWith('.') && args.namespace === 'file' && args.importer && path.isAbsolute(args.importer)) {
          const resolved = path.resolve(path.dirname(args.importer), args.path);
          // Al devolver un `path` explícito nos saltamos el resolveExtensions
          // nativo de esbuild, así que hay que probarlas a mano. Para
          // framer-motion/lucide-react (siempre extensión explícita en sus
          // relativos) el primer candidato ya es un archivo real y esto es un
          // no-op. Para paquetes con salida tsc extension-less (p.ej. los
          // dist/module/*.js de @supabase/auth-js|realtime-js|functions-js,
          // que importan entre sí como './AuthClient' sin '.js') hace falta
          // probar sufijos o el import no resuelve.
          const candidates = [resolved, resolved + '.js', resolved + '.mjs', resolved + '.cjs',
            resolved + '/index.js', resolved + '/index.mjs'];
          const match = candidates.find(c => {
            try { return fs.statSync(c).isFile(); } catch { return false; }
          });
          return { path: match || resolved, sideEffects: false };
        }

        let resolvedPath;

        if (args.path.startsWith('@/')) {
          // Alias @ → src/
          resolvedPath = 'src/' + args.path.slice(2);
        } else if (args.path.startsWith('.')) {
          // Import relativo
          const importerDir = path.posix.dirname(args.importer);
          resolvedPath = path.posix.normalize(path.posix.join(importerDir, args.path));
        } else {
          return null;
        }

        // Probar extensiones
        const candidates = [
          resolvedPath,
          resolvedPath + '.tsx',
          resolvedPath + '.ts',
          resolvedPath + '.jsx',
          resolvedPath + '.js',
          resolvedPath + '.css',
          resolvedPath + '/index.tsx',
          resolvedPath + '/index.ts',
          resolvedPath + '/index.js'
        ];

        for (const candidate of candidates) {
          if (files[candidate]) {
            return { path: candidate, namespace: 'virtual' };
          }
        }

        return {
          errors: [{ text: `Cannot resolve "${args.path}" from "${args.importer}"` }]
        };
      });

      // Cargar contenido desde el filesObj
      build.onLoad({ filter: /.*/, namespace: 'virtual' }, args => {
        const rawContents = files[args.path];
        if (!rawContents) {
          return { errors: [{ text: `File not found in virtual FS: ${args.path}` }] };
        }
        const ext = path.posix.extname(args.path);
        let loader = 'tsx';
        if (ext === '.ts') loader = 'ts';
        else if (ext === '.js') loader = 'js';
        else if (ext === '.jsx') loader = 'jsx';
        else if (ext === '.css') loader = 'css';

        // CAMBIO 1 — inyección de data-oid en compile-time. SÓLO archivos .tsx/.jsx
        // del proyecto (namespace 'virtual'); nunca vendored/node_modules/esm.sh
        // (esos viven en otros namespaces / se sirven desde disco). Ante CUALQUIER
        // fallo del transform, este archivo se compila SIN instrumentar y se loguea
        // — la instrumentación jamás puede tumbar un compile.
        let contents = rawContents;
        if (ext === '.tsx' || ext === '.jsx') {
          const slug = fileSlugFor(args.path);
          try {
            const { code, count, lines } = instrumentSource(rawContents, slug);
            contents = code;
            if (count > 0 && oidMap) oidMap[slug] = args.path;
            if (count > 0 && oidLines) oidLines[slug] = lines;
          } catch (err) {
            console.warn('[compiler] data-oid instrumentation skipped for',
              args.path, '—', err && err.message ? err.message : err);
          }
        }
        return { contents, loader };
      });

      // Gate de deps externas: sólo rechaza Node.js builtins (con o sin prefijo
      // "node:"). El resto pasa y lo resuelve el compile: ALLOWED_DEPS/alias vía
      // build.alias primero, plugin esm.sh como fallback. Si esm.sh no resuelve
      // un paquete, el error de fetch del plugin lo reporta — no hace falta gate.
      build.onResolve({ filter: /^[^.@\/]/ }, args => {
        // Gate de URL imports: un specifier http(s) completo del PROYECTO nunca
        // debe caer al plugin esm.sh (lo prefijaría → fetch 400). Se rechaza aquí,
        // en virtualFilesPlugin (registrado ANTES de esmShResolverPlugin), para
        // que corra antes que el fallback CDN. Se excluye el caso legítimo de una
        // URL que proviene de DENTRO de un módulo esm.sh (namespace 'esmsh' o
        // importer http): esos imports transitivos sí son URLs válidas que el
        // esmShResolverPlugin resuelve contra el módulo importador.
        if (/^https?:\/\//.test(args.path) &&
            args.namespace !== 'esmsh' &&
            !(args.importer && args.importer.startsWith('http'))) {
          return {
            errors: [{
              text: 'URL imports are not supported. Fonts are already loaded in index.html; npm packages must be imported by name.'
            }]
          };
        }
        const rootModule = args.path.replace(/^node:/, '').split('/')[0];
        if (NODE_BUILTINS.has(rootModule)) {
          return {
            errors: [{
              text: `Module "${args.path}" is a Node.js builtin and cannot run in the browser preview.`
            }]
          };
        }
        // null = deja que esbuild siga: build.alias / plugin esm.sh resuelven.
        return null;
      });
    }
  };
}

// Resuelve una ruta relativa a este archivo a una ruta de filesystem nativa,
// portable entre Windows y Linux. `new URL(rel, import.meta.url).pathname` NO
// sirve en Windows: da "/C:/Users/..." (con la barra inicial antes de la letra
// de unidad), y ese string pasado directo a fs/path hace que Windows le
// anteponga la unidad actual otra vez → "C:\C:\Users\...\" (ENOENT). En Linux
// nunca se manifestaba porque no hay letras de unidad. fileURLToPath es la
// conversión correcta en ambos sistemas.
const localModule = (relPath) => fileURLToPath(new URL(relPath, import.meta.url));

// Alias map de esbuild: redirige los bare imports a las builds locales (preview)
// para garantizar una sola instancia de React/router en todo el bundle.
const ALIAS = {
  'react': localModule('../node_modules/react-preview/cjs/react.development.js'),
  'react-dom': localModule('../node_modules/react-dom-preview/cjs/react-dom.development.js'),
  'react-dom/client': localModule('../node_modules/react-dom-preview/cjs/react-dom.development.js'),
  'react/jsx-runtime': localModule('../node_modules/react-preview/cjs/react-jsx-runtime.development.js'),
  'scheduler': localModule('../node_modules/react-dom-preview/node_modules/scheduler/cjs/scheduler.development.js'),
  'react-router-dom-preview': localModule('../node_modules/react-router-dom-preview/dist/react-router-dom.development.js'),
  'react-router': localModule('../node_modules/react-router-dom-preview/node_modules/react-router/dist/react-router.development.js'),
  '@remix-run/router': localModule('../node_modules/@remix-run/router/dist/router.cjs.js'),
  // Builds ESM locales para los helpers de UI que el runtime context promete
  // "locally bundled". Con el entry ESM, esbuild hace tree-shaking y solo
  // empaqueta los iconos/utilidades importados; nunca usar cjs/umd aquí (metería
  // la librería entera de iconos en cada bundle del preview).
  'lucide-react': localModule('../node_modules/lucide-react/dist/esm/lucide-react.js'),
  // framer-motion vendorizado igual que lucide-react: entry ESM local para que
  // esbuild tree-shakee y no caiga al fallback CDN de esm.sh en cada compilación.
  // Su barrel ESM reexporta desde ./components/**, ./render/** (archivos internos
  // que cubre la guarda de procedencia de imports relativos) y desde los bare
  // 'motion-dom'/'motion-utils' (su cierre de runtime), que también se aliasean a
  // sus entries ESM para que todo el paquete se resuelva localmente. 'react' y
  // 'react/jsx-runtime' que importa internamente ya los cubre el alias local.
  'framer-motion': localModule('../node_modules/framer-motion/dist/es/index.mjs'),
  'motion-dom': localModule('../node_modules/motion-dom/dist/es/index.mjs'),
  // Pasa por un shim que, sólo en las copias de la revisión visual, apaga las
  // animaciones (MotionGlobalConfig.skipAnimations). Reexporta todo el paquete.
  'motion-utils': localModule('./previewShims/motion-utils-measure.mjs'),
  'clsx': localModule('../node_modules/clsx/dist/clsx.mjs'),
  'tailwind-merge': localModule('../node_modules/tailwind-merge/dist/bundle-mjs.mjs'),
  // Cliente Supabase del preview. Su entry ESM reexporta, por bare specifier,
  // los 5 sub-paquetes de abajo — cada uno vendorizado a su propio entry ESM
  // (campo "module" de su package.json, verificado en node_modules; ninguno
  // expone cjs/umd aquí) para que esbuild trate el árbol completo como local y
  // no dispare fetch a esm.sh por cada uno. Grafo de relativos recorrido
  // completo con @babel/parser (no basta con grep: hay comentarios/strings
  // que citan nombres de paquete sin ser imports reales). tslib (vía auth-js
  // y functions-js) e iceberg-js (vía storage-js) también están vendorizados
  // más abajo, a sus propios entries ESM.
  '@supabase/supabase-js': localModule('../node_modules/@supabase/supabase-js/dist/index.mjs'),
  '@supabase/auth-js': localModule('../node_modules/@supabase/auth-js/dist/module/index.js'),
  '@supabase/postgrest-js': localModule('../node_modules/@supabase/postgrest-js/dist/index.mjs'),
  '@supabase/realtime-js': localModule('../node_modules/@supabase/realtime-js/dist/module/index.js'),
  '@supabase/storage-js': localModule('../node_modules/@supabase/storage-js/dist/index.mjs'),
  '@supabase/functions-js': localModule('../node_modules/@supabase/functions-js/dist/module/index.js'),
  // tslib/package.json → exports['.'].module = './tslib.es6.mjs'
  // iceberg-js/package.json → exports['.'].import = './dist/index.mjs'
  'tslib': localModule('../node_modules/tslib/tslib.es6.mjs'),
  'iceberg-js': localModule('../node_modules/iceberg-js/dist/index.mjs')
};

// Base URL del CDN, configurable vía env para tests / mirrors
const ESM_BASE = process.env.ESM_CDN_BASE || 'https://esm.sh';

// Caché module-level keyed por URL. El preview recompila en cada keystroke;
// sin caché re-fetcheamos lo mismo una y otra vez y pegamos rate limits.
const esmShCache = new Map();

// Fallback CDN del runtime híbrido: resuelve cualquier bare import de npm que NO
// esté en el alias map ni sea archivo del proyecto, fetcheándolo desde esm.sh en
// compile-time. Debe ir DESPUÉS de virtualFilesPlugin para que los archivos del
// proyecto y el alias ganen la resolución primero.
function esmShResolverPlugin() {
  // Deps que SIEMPRE las maneja el alias local. Nunca deben ir a esm.sh: así
  // garantizamos una sola instancia de React en todo el bundle. Se construye a
  // partir del alias map para que cualquier módulo aliaseado (incluido
  // react-router-dom-preview, @remix-run/router, etc.) quede cubierto.
  const LOCAL_MODULES = new Set([...Object.keys(ALIAS), 'react-router-dom']);

  // true si p es un módulo local exacto o un subpath de uno (name + '/...').
  // El prefix-match evita que subpaths como 'lucide-react/…' o
  // 'react-dom/client-like' se fuguen al CDN.
  const isLocalModule = (p) => {
    if (LOCAL_MODULES.has(p)) return true;
    for (const name of LOCAL_MODULES) {
      if (p.startsWith(name + '/')) return true;
    }
    return false;
  };

  return {
    name: 'esm-sh-resolver',
    setup(build) {
      // CAMBIO 2 — instrumentación de latencia CDN (diagnóstico de los 16s).
      // Colector POR BUILD (el plugin se instancia en cada esbuild.build): cuenta
      // sólo los fetches de red REALES a esm.sh — un hit de caché no es un fetch y
      // no suma. Al terminar el build se emite el resumen. Si el resumen dice
      // N=0 y el esbuild total sigue >10s, ninguna latencia CDN explica el tiempo:
      // el cuello de botella es CPU de la instancia y la decisión pasa a infra.
      let cdnFetchCount = 0;
      let cdnFetchTotalMs = 0;

      build.onResolve({ filter: /.*/ }, args => {
        // Módulos locales (alias map) y cualquier *-preview → nunca a esm.sh.
        // Va PRIMERO, gana a TODO (incluso a imports que vienen de dentro de un
        // módulo esm.sh), para que p.ej. 'react' importado por lucide-react
        // resuelva al React local: una sola instancia de React en el bundle.
        if (isLocalModule(args.path) || args.path.endsWith('-preview')) {
          return undefined;
        }

        // Relativos y alias del proyecto → los maneja virtualFilesPlugin / alias
        if (args.path === '.' || args.path.startsWith('src/') || args.path.startsWith('@/')) {
          return undefined;
        }

        // Import transitivo desde dentro de un módulo esm.sh: resolver contra el importer
        if (args.namespace === 'esmsh' || (args.importer && args.importer.startsWith('http'))) {
          return { path: new URL(args.path, args.importer).href, namespace: 'esmsh' };
        }

        // Cualquier otro bare specifier → esm.sh.
        // ?external es CRÍTICO: evita que esm.sh bundlee su propia copia de React.
        console.warn('[compiler] CDN fallback:', args.path, '| importer:',
          args.importer || 'n/a', '| namespace:', args.namespace || 'n/a');
        const url = `${ESM_BASE}/${args.path}?external=react,react-dom,react-router-dom`;
        return { path: url, namespace: 'esmsh' };
      });

      // onResolve ADICIONAL scoped al namespace esmsh: resuelve los imports que
      // surgen de DENTRO de un módulo esm.sh (paquetes multi-módulo como
      // framer-motion). Los relativos/absolutos deben resolverse contra el módulo
      // importador, no contra el filesystem virtual del proyecto.
      build.onResolve({ filter: /.*/, namespace: 'esmsh' }, args => {
        // Bare imports externalizados (react, react-dom...) → alias local.
        if (isLocalModule(args.path) || args.path.endsWith('-preview')) return undefined;
        // Relativos y absolutos → resolver contra el módulo importador.
        if (args.path.startsWith('.') || args.path.startsWith('/'))
          return { path: new URL(args.path, args.importer).href, namespace: 'esmsh' };
        // Bare specifiers nuevos importados por un módulo CDN → esm.sh con external.
        return { path: `${ESM_BASE}/${args.path}?external=react,react-dom,react-router-dom`, namespace: 'esmsh' };
      });

      build.onLoad({ filter: /.*/, namespace: 'esmsh' }, async args => {
        if (esmShCache.has(args.path)) {
          return esmShCache.get(args.path);
        }

        // CAMBIO 2 — cronometrar el fetch de red. Se mide y loguea SIEMPRE que
        // haya salida a red (aunque el status no sea ok): un 404 también consume
        // latencia y debe contarse en el diagnóstico.
        const fetchStart = Date.now();
        const res = await fetch(args.path);
        const fetchMs = Date.now() - fetchStart;
        cdnFetchCount += 1;
        cdnFetchTotalMs += fetchMs;
        console.log(`[compile] CDN fetch: ${args.path} ${fetchMs}ms`);

        if (!res.ok) {
          return { errors: [{ text: `esm.sh fetch ${res.status}: ${args.path}` }] };
        }

        const result = { contents: await res.text(), loader: 'js' };
        esmShCache.set(args.path, result);
        return result;
      });

      // CAMBIO 2 — resumen al final del build. N=0 significa que ningún fetch a
      // esm.sh ocurrió (todo resuelto por alias local o servido de caché): si el
      // esbuild total sigue alto, la latencia no está en el CDN.
      build.onEnd(() => {
        console.log(`[compile] CDN fetches: ${cdnFetchCount}, total ${cdnFetchTotalMs}ms`);
      });
    }
  };
}

// ---------------------------------------------------------------------------
// lucideFacadePlugin — fachada de lucide-react por análisis estático real.
// Portado tal cual (sin cambios de lógica) de scripts/compilerPerfHarness.mjs
// (E13/E13b/E13c), donde vivía como makeLucideFacadePlugin(filesObj, exportMap)
// + buildLucideExportMap() + scanLucideImports() por separado. ACTIVADO en
// compileFiles: se invoca antes del esbuild.build y su .plugin entra primero
// en la lista de plugins (misma posición relativa que usa el harness).
//
// El barrel de lucide-react (ALIAS['lucide-react']) hace
// `export { default as Heart, default as HeartIcon, ... } from './icons/heart.js'`
// por icono, con hasta 3 alias por icono y algunos alias NO triviales por
// convención kebab (p.ej. Verified → badge-check.js). Por eso el mapa
// nombre-exportado → './icons/xxx.js' se construye parseando el barrel real
// con @babel/parser (mismo parser que instrumentSource usa arriba) en vez de
// derivar el nombre de archivo a mano — así cualquier alias que el barrel
// real reconozca, la fachada también lo reconoce. El mapa se cachea a nivel
// de módulo: el barrel no cambia entre compilaciones del mismo proceso.
//
// FAIL-SAFE: un import default o `import * as X` de 'lucide-react', o un
// icono nombrado que no aparece en el mapa de exports o cuyo archivo no
// existe en disco, abandona la fachada por completo — el plugin no registra
// ningún onResolve para 'lucide-react' y esbuild cae al ALIAS actual (barrel
// completo), exactamente como si el plugin no estuviera.
// ---------------------------------------------------------------------------
const LUCIDE_ICONS_DIR = localModule('../node_modules/lucide-react/dist/esm/icons/');
const LUCIDE_BARREL_PATH = ALIAS['lucide-react'];
const LUCIDE_BABEL_PARSE_OPTS = { sourceType: 'module', plugins: ['jsx', 'typescript'], errorRecovery: false };

let lucideExportMapCache = null;

// Parsea el barrel REAL una vez (@babel/parser, no regex) y construye
// nombre-exportado → './icons/xxx.js' leyendo cada
// `export { default as X, ... } from './icons/xxx.js'`. Cacheado a nivel de
// módulo: el barrel instalado no cambia durante la vida del proceso.
function buildLucideExportMap() {
  if (lucideExportMapCache) return lucideExportMapCache;
  const barrelSrc = fs.readFileSync(LUCIDE_BARREL_PATH, 'utf8');
  const ast = babelParser.parse(barrelSrc, LUCIDE_BABEL_PARSE_OPTS);
  const map = new Map();
  for (const node of ast.program.body) {
    if (node.type !== 'ExportNamedDeclaration' || !node.source) continue;
    const src = node.source.value;
    if (!src.startsWith('./icons/')) continue;
    for (const spec of node.specifiers) {
      if (spec.type !== 'ExportSpecifier') continue;
      const exportedName = spec.exported.name ?? spec.exported.value;
      map.set(exportedName, src);
    }
  }
  lucideExportMapCache = map;
  return map;
}

// Escanea filesObj con @babel/parser y devuelve los specifiers nombrados de
// TODOS los `import { ... } from 'lucide-react'`, más el motivo de fail-safe
// si aparece un import default o `import * as X`.
function scanLucideImports(filesObj) {
  const specifiers = new Set();
  let failSafeReason = null;

  for (const [filePath, source] of Object.entries(filesObj)) {
    if (!/\.(tsx|jsx|ts|js)$/.test(filePath)) continue;
    let ast;
    try {
      ast = babelParser.parse(source, LUCIDE_BABEL_PARSE_OPTS);
    } catch {
      continue; // el error de parseo real, si lo hay, lo reporta el build principal
    }
    for (const node of ast.program.body) {
      if (node.type !== 'ImportDeclaration' || node.source.value !== 'lucide-react') continue;
      if (node.importKind === 'type') continue; // import type { ... } no genera binding en runtime
      for (const spec of node.specifiers) {
        if (spec.type === 'ImportSpecifier') {
          if (spec.importKind === 'type') continue;
          specifiers.add(spec.imported.name ?? spec.imported.value);
        } else if (spec.type === 'ImportDefaultSpecifier') {
          failSafeReason = failSafeReason ?? `import default de 'lucide-react' en ${filePath}`;
        } else if (spec.type === 'ImportNamespaceSpecifier') {
          failSafeReason = failSafeReason ?? `import * as ... de 'lucide-react' en ${filePath}`;
        }
      }
    }
  }

  return { specifiers: [...specifiers], failSafeReason };
}

// Construye la fachada para UN filesObj concreto. Devuelve tanto el plugin
// esbuild (name: 'lucide-facade') como el diagnóstico (active/failSafeReason/
// specifiers/resolvedIconCount) que el LOG obligatorio de abajo usa y que
// scripts/compilerPerfHarness.mjs también consume para su propio reporte.
function lucideFacadePlugin(filesObj) {
  const exportMap = buildLucideExportMap();
  const { specifiers, failSafeReason: importFailSafeReason } = scanLucideImports(filesObj);
  let failSafeReason = importFailSafeReason;
  const resolvedIcons = [];

  if (!failSafeReason) {
    for (const name of specifiers) {
      const relPath = exportMap.get(name);
      if (!relPath) {
        failSafeReason = `icono '${name}' no está en el mapa de exports del barrel real de lucide-react`;
        break;
      }
      const absPath = path.join(LUCIDE_ICONS_DIR, relPath.slice('./icons/'.length));
      if (!fs.existsSync(absPath)) {
        failSafeReason = `archivo de icono no existe en disco para '${name}': ${absPath}`;
        break;
      }
      resolvedIcons.push({ name, absPath });
    }
  }

  const active = failSafeReason === null;

  // LOG OBLIGATORIO — sin esto la degradación a fail-safe es muda y no se ve
  // en los logs de Render.
  if (active) {
    console.log(`[compile] lucide-facade: ${resolvedIcons.length} iconos`);
  } else {
    console.log(`[compile] lucide-facade: FAIL-SAFE (${failSafeReason})`);
  }

  const plugin = {
    name: 'lucide-facade',
    setup(build) {
      if (!active) return; // fail-safe: no registra onResolve, esbuild cae al ALIAS (barrel completo)
      build.onResolve({ filter: /^lucide-react$/ }, () => ({ path: 'lucide-react-facade', namespace: 'lucide-facade' }));
      // Los `export { default as X } from "<ruta absoluta>"` DENTRO del módulo
      // generado son rutas de disco ya resueltas — sin este onResolve,
      // esmShResolverPlugin (que registra un onResolve /.*/ genérico más
      // adelante en la cadena) las trataría como specifiers "no locales" y las
      // mandaría a esm.sh. Al restringir por namespace:'lucide-facade' sólo se
      // capturan resolves de imports que parten del propio módulo generado,
      // forzando la carga normal de archivo.
      build.onResolve({ filter: /.*/, namespace: 'lucide-facade' }, args => ({ path: args.path }));
      build.onLoad({ filter: /.*/, namespace: 'lucide-facade' }, () => {
        const contents = resolvedIcons
          .map(({ name, absPath }) => `export { default as ${name} } from ${JSON.stringify(absPath)};`)
          .join('\n');
        return { contents, loader: 'js', resolveDir: process.cwd() };
      });
    }
  };

  return { plugin, active, failSafeReason, specifiers, resolvedIconCount: resolvedIcons.length };
}

// CAMBIO 1 — Captura de errores PRE-BUNDLE.
//
// Este script se inyecta como PRIMER <script> del <head>, antes incluso del
// vendor de tailwind y del bundle, para que los listeners de error estén
// montados cuando el módulo del bundle se evalúa. Antes, los listeners vivían
// dentro del PREVIEW_CLIENT_SCRIPT, que va DESPUÉS del bundle: un error en la
// evaluación top-level del módulo (p. ej. `null.x` a nivel superior) explotaba
// sin listeners montados → nada llegaba al chat. Sólo se capturaban los errores
// dentro del render de React (vía el ErrorBoundary).
//
// Sin dependencias de nada más del cliente: sólo el registro de los listeners
// 'error'/'unhandledrejection', el Set de deduplicación y el postMessage al
// parent. Conserva el formato actual ('preview-runtime-error') — el listener de
// StudioEngine no cambia.
const PREVIEW_ERROR_CAPTURE_SCRIPT = `
(function() {
  // Deduplicación por carga: un loop de re-render de React dispararía window.onerror
  // en bucle. Cada firma de error se reporta UNA sola vez por carga del preview
  // (el srcdoc se regenera en cada compilación → el Set arranca vacío en cada carga).
  var __forgeReportedErrors = new Set();
  function reportRuntimeError(payload) {
    var signature = [payload.message, payload.filename, payload.lineno, payload.source]
      .map(function (v) { return v == null ? '' : String(v); })
      .join('|');
    if (__forgeReportedErrors.has(signature)) return;
    __forgeReportedErrors.add(signature);
    var message = { type: 'preview-runtime-error' };
    for (var key in payload) {
      if (Object.prototype.hasOwnProperty.call(payload, key)) message[key] = payload[key];
    }
    window.parent.postMessage(message, '*');
  }

  // Heurística módulo-vs-render (CAMBIO 1d): si el error salta antes de que React
  // haya montado (el #root aún no tiene hijos), el código falló al CARGAR
  // (evaluación top-level del bundle), no dentro del render de un componente ya
  // montado. El div #root se parsea antes que el <script> del bundle, así que
  // cuando el error top-level dispara este handler el elemento ya existe en el
  // DOM y basta consultar si tiene hijos. Con esto el mensaje del chat puede
  // distinguir "El código falló al cargar" de "Error en <componente>". El prompt
  // del fix dirigido funciona igual con ambos (stack + archivo).
  function errorSource() {
    var root = document.getElementById('root');
    if (!root || root.childElementCount === 0) return 'module-evaluation';
    return 'window-error';
  }

  window.addEventListener('error', function (event) {
    reportRuntimeError({
      message: event.message,
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
      stack: event.error && event.error.stack ? event.error.stack : null,
      source: errorSource()
    });
  });

  window.addEventListener('unhandledrejection', function (event) {
    var reason = event.reason;
    reportRuntimeError({
      message: 'Unhandled promise rejection: ' + ((reason && reason.message) || reason),
      stack: reason && reason.stack ? reason.stack : null,
      source: errorSource()
    });
  });
})();
`;

const PREVIEW_CLIENT_SCRIPT = `
(function() {
  console.log('Preview Client Active');
  let currentMode = 'interaction';
  let selectedOid = null;

  // PR-2 — Modo Visual determinista. El picker vive DENTRO del iframe y trabaja
  // sobre data-oid (que el compilador estampó en cada elemento nativo). Resalta y
  // selecciona el elemento FUENTE; como un oid puede repetirse en el DOM (N
  // instancias de un .map()), la selección resalta TODAS las instancias del mismo
  // oid. El scroll NUNCA se intercepta (no tocamos wheel/touch): sólo hover y
  // click. El resaltado se hace con outline (no afecta layout) vía clases propias.
  var HILITE_STYLE_ID = '__forge-visual-hilite';
  function ensureHiliteStyle() {
    if (document.getElementById(HILITE_STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = HILITE_STYLE_ID;
    style.textContent =
      '.__forge-hover{outline:2px dashed #E54D5B !important;outline-offset:-1px !important;cursor:pointer !important;}' +
      '.__forge-selected{outline:2px solid #E54D5B !important;outline-offset:-1px !important;box-shadow:0 0 0 3px rgba(229,77,91,0.25) !important;}';
    (document.head || document.documentElement).appendChild(style);
  }

  function clearClass(cls) {
    var nodes = document.querySelectorAll('.' + cls);
    for (var i = 0; i < nodes.length; i++) nodes[i].classList.remove(cls);
  }

  // K3b (2026-10-18): franja "Borrador" sobre las secciones de catálogo / historia
  // sin contenido del usuario. Sólo existe en la vista previa (la manda Wyrd por
  // mensaje; el sitio publicado no tiene este script). La sección se ubica por
  // su data-oid (archivo + número de <section>), nunca por archivo entero.
  var draftSig = '';
  var draftLayer = null;
  function draftTarget(d) {
    var prefix = d.slug + ':';
    var all = document.querySelectorAll('[data-oid^="' + prefix + '"]');
    var sections = [];
    for (var i = 0; i < all.length; i++) if (all[i].tagName === 'SECTION') sections.push(all[i]);
    if (d.section >= 0 && sections[d.section]) return sections[d.section];
    for (var j = 0; j < all.length; j++) {
      var p = all[j].parentElement;
      if (!p || !p.closest('[data-oid^="' + prefix + '"]')) return all[j];
    }
    return null;
  }
  function drawDrafts(list) {
    var found = [];
    for (var i = 0; i < list.length; i++) {
      var el = draftTarget(list[i]);
      if (!el) continue;
      var r = el.getBoundingClientRect();
      found.push({ d: list[i], x: r.left + window.scrollX, y: r.top + window.scrollY, w: r.width, h: r.height });
    }
    var sig = JSON.stringify(found.map(function (f) { return [f.d.id, f.d.text, Math.round(f.x), Math.round(f.y), Math.round(f.w), Math.round(f.h)]; }));
    if (sig === draftSig) return;
    draftSig = sig;
    if (!draftLayer) {
      draftLayer = document.createElement('div');
      draftLayer.setAttribute('data-wyrd-drafts', '');
      draftLayer.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;z-index:2147483000;pointer-events:none;';
      document.body.appendChild(draftLayer);
    }
    draftLayer.innerHTML = '';
    found.forEach(function (f) {
      var frame = document.createElement('div');
      frame.style.cssText = 'position:absolute;left:' + f.x + 'px;top:' + f.y + 'px;width:' + f.w + 'px;height:' + f.h + 'px;' +
        'outline:2px dashed #d97706;outline-offset:-2px;pointer-events:none;';
      var badge = document.createElement('div');
      badge.style.cssText = 'position:absolute;left:12px;top:12px;display:flex;align-items:center;gap:10px;max-width:calc(100% - 24px);' +
        'background:#b45309;color:#fff;font:600 13px/1.3 system-ui,sans-serif;padding:8px 10px 8px 12px;border-radius:8px;' +
        'box-shadow:0 4px 14px rgba(0,0,0,.25);pointer-events:auto;';
      var text = document.createElement('span');
      text.textContent = f.d.text;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = f.d.confirm;
      btn.style.cssText = 'background:#fff;color:#92400e;border:0;border-radius:6px;padding:5px 10px;font:600 12px system-ui,sans-serif;cursor:pointer;flex-shrink:0;';
      btn.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        btn.disabled = true;
        window.parent.postMessage({ type: 'wyrd-draft-confirm', id: f.d.id }, '*');
      });
      badge.appendChild(text);
      badge.appendChild(btn);
      frame.appendChild(badge);
      draftLayer.appendChild(frame);
    });
  }

  // Ancestro más cercano con data-oid (incluido el propio target).
  function nearestOid(el) {
    if (!el || !el.closest) return null;
    return el.closest('[data-oid]');
  }

  function markSelected(oid) {
    clearClass('__forge-selected');
    if (!oid) return;
    var nodes = document.querySelectorAll('[data-oid="' + oid + '"]');
    for (var i = 0; i < nodes.length; i++) nodes[i].classList.add('__forge-selected');
  }

  function deselect() {
    selectedOid = null;
    clearClass('__forge-selected');
    clearClass('__forge-hover');
    window.parent.postMessage({ type: 'element-deselected' }, '*');
  }

  window.addEventListener('message', (event) => {
    var data = event.data || {};
    if (data.type === 'set-mode') {
      currentMode = data.mode;
      if (currentMode === 'visual') {
        ensureHiliteStyle();
      } else {
        clearClass('__forge-hover');
        clearClass('__forge-selected');
        selectedOid = null;
      }
    } else if (data.type === 'wyrd-drafts') {
      drawDrafts(Array.isArray(data.drafts) ? data.drafts : []);
    } else if (data.type === 'clear-selection') {
      selectedOid = null;
      clearClass('__forge-hover');
      clearClass('__forge-selected');
    } else if (data.type === 'apply-visual-edit') {
      // Reflejo optimista (CAMBIO 3e): aplica el cambio a TODAS las instancias del
      // oid antes de que llegue la recompilación, para que no haya parpadeo. Nunca
      // toca el fuente — updateCode escribe el fuente SIN oids (strip-on-persist).
      var nodes = document.querySelectorAll('[data-oid="' + data.oid + '"]');
      for (var i = 0; i < nodes.length; i++) {
        var node = nodes[i];
        if (typeof data.className === 'string') {
          node.setAttribute('class', data.className);
        }
        if (typeof data.text === 'string' && nodes.length === 1) {
          node.textContent = data.text;
        }
      }
      // setAttribute('class', …) pisó la clase de selección: repónla.
      if (selectedOid === data.oid) markSelected(selectedOid);
    }
  });

  window.addEventListener('mousemove', (event) => {
    if (currentMode !== 'visual') return;
    var el = nearestOid(event.target);
    var prev = document.querySelector('.__forge-hover');
    if (prev && prev !== el) prev.classList.remove('__forge-hover');
    // No pintar hover sobre lo ya seleccionado (evita doble borde).
    if (el && !el.classList.contains('__forge-selected')) {
      el.classList.add('__forge-hover');
    }
  }, true);

  window.addEventListener('click', (event) => {
    if (currentMode !== 'visual') return;
    event.preventDefault();
    event.stopPropagation();

    var el = nearestOid(event.target);
    if (!el) { deselect(); return; }

    var oid = el.getAttribute('data-oid');
    selectedOid = oid;
    clearClass('__forge-hover');
    markSelected(oid);

    var instanceCount = document.querySelectorAll('[data-oid="' + oid + '"]').length;
    var className = el.getAttribute('class') || '';
    // Quitar nuestras clases de resaltado del className reportado al fuente.
    className = className.replace(/\\b__forge-(hover|selected)\\b/g, '').replace(/\\s+/g, ' ').trim();
    var text = (el.textContent || '').trim().slice(0, 200);

    window.parent.postMessage({
      type: 'element-selected',
      payload: {
        oid: oid,
        tagName: el.tagName.toLowerCase(),
        className: className,
        textContent: text,
        instanceCount: instanceCount,
        // Editar el texto reemplaza los hijos; si el elemento contiene otros
        // elementos, el panel deshabilita la edición de texto (sería destructiva).
        hasChildElements: el.children.length > 0
      }
    }, '*');
  }, true);

  window.addEventListener('keydown', (event) => {
    if (currentMode === 'visual' && event.key === 'Escape') {
      deselect();
    }
  });

  // Interceptor global de anchors (fase de captura). Solo actúa fuera del modo
  // visual — en visual el handler de arriba ya hace preventDefault de todo.
  // Evita que un click en un link interno navegue el iframe de verdad y abandone
  // el srcdoc (pantalla negra).
  window.addEventListener('click', (event) => {
    if (currentMode === 'visual') return;
    const a = event.target && event.target.closest && event.target.closest('a[href]');
    if (!a) return;
    const href = a.getAttribute('href');
    if (href.charAt(0) === '#') {
      // Ancla interna: scroll suave al elemento con ese id, si existe.
      event.preventDefault();
      const el = document.getElementById(href.slice(1));
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    } else if (href.charAt(0) === '/') {
      // Ruta interna: delegar al MemoryRouter vía el puente de navegación.
      // El catch-all (path="*" → NotFound) atiende rutas inexistentes.
      event.preventDefault();
      if (window.__forgeNavigate) window.__forgeNavigate(href);
    } else if (/^(https?:|mailto:|tel:)/i.test(href)) {
      // Externos: el sandbox no puede honrarlos y navegar rompería el srcdoc.
      event.preventDefault();
    }
  }, true);

  // CAMBIO 1 — el registro de los listeners de error ('error'/'unhandledrejection')
  // se movió al PREVIEW_ERROR_CAPTURE_SCRIPT, que se inyecta como PRIMER script del
  // <head> (antes del bundle), para capturar también los errores de la evaluación
  // top-level del módulo. Aquí sólo quedan los modos/anchors/navegación.
})();
`;

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

/**
 * Direcciones de arte (2026-10-14): el motor de Tailwind 4 del navegador ignora
 * un `@theme` dentro de un <style> normal, pero sí lo lee en
 * <style type="text/tailwindcss">. esbuild conserva el `@theme` (sin los
 * comentarios marcadores), así que aquí se separan los bloques contando llaves.
 * El sitio publicado no necesita esto: Tailwind 4 compila el index.css tal cual.
 */
export function splitThemeBlocks(css) {
  const src = String(css ?? '');
  const themes = [];
  let rest = '';
  let i = 0;
  while (i < src.length) {
    const at = src.indexOf('@theme', i);
    if (at === -1) { rest += src.slice(i); break; }
    const open = src.indexOf('{', at);
    if (open === -1) { rest += src.slice(i); break; }
    let depth = 0;
    let end = open;
    for (; end < src.length; end++) {
      if (src[end] === '{') depth++;
      else if (src[end] === '}' && --depth === 0) break;
    }
    rest += src.slice(i, at);
    themes.push(src.slice(at, end + 1));
    i = end + 1;
  }
  return { theme: themes.join('\n'), rest };
}

function generateHTML(bundleCode, cssCode, fontLinks = '') {
  const { theme, rest } = splitThemeBlocks(cssCode);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <!-- CAMBIO 1 — captura de errores PRE-BUNDLE: PRIMER script del <head>, antes
       del vendor de tailwind y del bundle, para que los listeners de error estén
       montados cuando el módulo del bundle se evalúa. -->
  <script>
${PREVIEW_ERROR_CAPTURE_SCRIPT}
  </script>
  <link rel="stylesheet" href="/vendor/tailwind-base.css">
  <script src="/vendor/tailwindcss-browser.js"></script>
  ${theme ? `<style type="text/tailwindcss">${theme}</style>` : ''}
  <!-- 2026-10-05: las fuentes del DESIGN.md (los <link> del index.html del
       proyecto). Antes el preview no las cargaba y el publicado sí. -->
  ${fontLinks}
  <style>body{margin:0;}#root{min-height:100vh;}${rest || ''}</style>
</head>
<body>
  <div id="root"></div>
  <script>
${bundleCode}
  </script>
  <script>
${PREVIEW_CLIENT_SCRIPT}
  </script>
</body>
</html>`;
}

// Exportados para tests unitarios (verifican el orden de inyección del CAMBIO 1
// y el transform de instrumentación data-oid).
export { generateHTML, PREVIEW_ERROR_CAPTURE_SCRIPT, PREVIEW_CLIENT_SCRIPT, instrumentSource, fileSlugFor };

// Exportados para que scripts/compilerPerfHarness.mjs mida el compilador real
// en vez de copias locales.
export { NODE_BUILTINS, ALIAS, routerShimPlugin, virtualFilesPlugin, esmShResolverPlugin, lucideFacadePlugin };

function generateErrorHTML(message, details) {
  const safeMessage = escapeHtml(message || 'Unknown compile error');
  const safeDetails = escapeHtml(JSON.stringify(details || {}, null, 2));
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
body { background:#1a0000; color:#ff8888; font-family:monospace; padding:20px; margin:0; }
pre { white-space: pre-wrap; word-break: break-word; }
</style></head><body>
<h2>Compile Error</h2>
<p>${safeMessage}</p>
<pre>${safeDetails}</pre>
</body></html>`;
}

export async function compileFiles(filesObj, dbCredentials = null) {
  if (!filesObj || typeof filesObj !== 'object') {
    return { error: 'filesObj must be an object', errorDetails: null };
  }

  // Determinar entrypoint: prefer src/main.tsx, fallback a src/index.tsx
  const entryCandidates = ['src/main.tsx', 'src/main.ts', 'src/index.tsx', 'src/index.ts'];
  const entry = entryCandidates.find(c => filesObj[c]);
  if (!entry) {
    return {
      error: 'No entrypoint found. Expected one of: ' + entryCandidates.join(', '),
      errorDetails: { filesProvided: Object.keys(filesObj) }
    };
  }

  // CAMBIO 2 — colector de oids. Se puebla en el onLoad de virtualFilesPlugin
  // por cada archivo .tsx/.jsx del proyecto instrumentado (slug → path completo)
  // y viaja en la respuesta de compile para el consumidor (PR-2).
  const oidMap = {};
  // Revisión visual: slug → línea de cada ordinal.
  const oidLines = {};

  // Desglose de tiempos: `total` cubre todo compileFiles (parseo del filesObj,
  // esbuild, generateHTML y armado de la respuesta); `esbuild` aísla el coste del
  // esbuild.build en sí. La diferencia total-esbuild es el resto del handler.
  const startTotal = Date.now();
  const fileCount = Object.keys(filesObj).length;

  const facade = lucideFacadePlugin(filesObj);

  try {
    const startEsbuild = Date.now();
    const result = await esbuild.build({
      entryPoints: [entry],
      bundle: true,
      write: false,
      outdir: 'dist',
      format: 'iife',
      target: ['es2020'],
      jsx: 'automatic',
      jsxImportSource: 'react',
      loader: { '.tsx': 'tsx', '.ts': 'ts', '.jsx': 'jsx', '.js': 'js', '.css': 'css' },
      mainFields: ['module', 'main'],
      conditions: ['development', 'module', 'browser', 'default'],
      resolveExtensions: ['.tsx', '.ts', '.jsx', '.js', '.mjs', '.cjs', '.css', '.json'],
      define: {
        'process.env.NODE_ENV': '"development"',
        'global': 'window',
        'import.meta.env.VITE_SUPABASE_URL': dbCredentials?.url
          ? JSON.stringify(dbCredentials.url) : 'undefined',
        'import.meta.env.VITE_SUPABASE_ANON_KEY': dbCredentials?.anonKey
          ? JSON.stringify(dbCredentials.anonKey) : 'undefined',
      },
      alias: ALIAS,
      banner: {
        js: '// Wyrd Forge preview bundle\n;(function(){'
      },
      footer: {
        js: '})();'
      },
      plugins: [facade.plugin, routerShimPlugin(), virtualFilesPlugin(filesObj, oidMap, oidLines), localPackagesPlugin(), esmShResolverPlugin()],
      logLevel: 'silent'
    });
    const esbuildMs = Date.now() - startEsbuild;

    let bundleJs = '';
    let bundleCss = '';
    for (const out of result.outputFiles) {
      if (out.path.endsWith('.css')) {
        bundleCss += out.text;
      } else {
        bundleJs += out.text;
      }
    }

    const html = generateHTML(bundleJs, bundleCss, fontLinksFromIndexHtml(filesObj['index.html']));
    const totalMs = Date.now() - startTotal;
    console.log(`[compile] TIMING: esbuild=${esbuildMs}ms total=${totalMs}ms (files: ${fileCount})`);
    return { html, oidMap, oidLines };

  } catch (err) {
    const errors = err.errors || [];
    const warnings = err.warnings || [];

    // esbuild entrega cada error como un Message con { text, location }, donde
    // location = { file, line, column, lineText, ... }. El auto-fix del Verifier
    // necesita el archivo/línea exactos; aplanar a string los pierde. Extraemos
    // del primer error un errorDetail estructurado, quitando el prefijo del
    // namespace virtual del path ("virtual:src/App.tsx" → "src/App.tsx") para
    // que coincida con las keys del filesObj del proyecto.
    // Normalizador compartido: cada Message de esbuild → CompileErrorDetail con
    // el prefijo del namespace virtual quitado del path.
    const toDetail = (e) => {
      const l = e?.location;
      return {
        message: e?.text ?? null,
        file: l?.file ? l.file.replace(/^virtual:/, '') : null,
        line: l?.line ?? null,
        lineText: l?.lineText ?? null
      };
    };

    const first = errors[0];
    const errorDetail = first ? toDetail(first) : null;

    // Lista COMPLETA de errores estructurados (no sólo el primero) para que el
    // Verifier agrupe por clase y repare por lotes en una sola llamada LLM.
    const errorDetailList = errors.map(toDetail);

    return {
      error: errors[0]?.text || err.message || 'esbuild compilation failed',
      errorDetails: { errors, warnings, message: err.message },
      errorDetail,
      errorDetailList
    };
  }
}
