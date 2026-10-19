import type { FileSystemTree } from '@webcontainer/api';
import { SHADCN_FILES, SHADCN_DEPENDENCIES } from './utils/shadcnDefaults';
import { UI_DIR, UI_COMPONENT_DEPENDENCIES } from './utils/shadcnComponents';
import { MOTION_DIR } from './utils/motionPrimitives';
import { SEO_FILE } from './utils/seoComponent';

// CIRUGÍA P1-6 — versión PINNEADA de framer-motion. Vendorizada en el runtime
// del preview (server/compiler.js ALIAS) y usada por las primitivas de motion.
// Mantener en lockstep con KNOWN_DEP_VERSIONS (AIOrchestrator).
const FRAMER_MOTION_VERSION = '11.15.0';

const commonFiles = {
  'package.json': {
    file: {
      contents: JSON.stringify({
        name: "vite-react-starter",
        private: true,
        version: "0.0.0",
        type: "module",
        scripts: {
          dev: "vite",
          build: "tsc -b && vite build",
          lint: "eslint .",
          preview: "vite preview"
        },
        dependencies: {
          react: "^18.3.1",
          "react-dom": "^18.3.1",
          // react-router-dom v7 (CIRUGÍA P1-6, CAMBIO 4): v6 (6.0.0–7.17.0) is
          // flagged by the open-redirect + constructor-injection advisories; the
          // fix lands in 7.18. The template only uses the stable
          // BrowserRouter/Routes/Route/Outlet/Link API, unchanged across v6→v7.
          "react-router-dom": "^7.18.2",
          "framer-motion": FRAMER_MOTION_VERSION,
          "@supabase/supabase-js": "^2.95.3",
          ...SHADCN_DEPENDENCIES,
          ...UI_COMPONENT_DEPENDENCIES
        },
        devDependencies: {
          "@eslint/js": "^9.9.0",
          "@types/node": "^22.5.5",
          "@types/react": "^18.3.3",
          "@types/react-dom": "^18.3.0",
          // vite 7 + plugin-react 5 (CIRUGÍA P1-6, CAMBIO 4): vite ≤6.4.2 and its
          // bundled esbuild ≤0.24.2 carry the dev-server path-traversal / request
          // advisories. vite 7 pulls esbuild ≥0.25, clearing both. Requires Node
          // ≥20.19, which the build environment provides.
          "@vitejs/plugin-react": "^5.1.1",
          autoprefixer: "^10.4.20",
          eslint: "^9.9.0",
          "eslint-plugin-react-hooks": "^5.1.0-rc.0",
          "eslint-plugin-react-refresh": "^0.4.9",
          globals: "^15.9.0",
          postcss: "^8.4.47",
          tailwindcss: "^3.4.13",
          typescript: "^5.5.3",
          "typescript-eslint": "^8.0.1",
          vite: "^7.3.6"
        }
      }, null, 2)
    }
  },
  'vite.config.ts': {
    file: {
      contents: `
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    host: '0.0.0.0',
    port: 8080,
  }
})
      `
    }
  },
  'postcss.config.js': {
      file: {
          contents: `
export default {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
}
          `
      }
  },
  // 2026-10-19 (Samuel): sin tailwind.config.js — Tailwind 4 (preview y publicado) lo ignora; los
  // colores, esquinas y sombras viven en src/theme.css (la dirección de arte).
  'components.json': SHADCN_FILES['components.json'],
  'index.html': {
    file: {
      contents: `
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Vite + React</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
      `
    }
  },
  'tsconfig.json': {
      file: {
          contents: JSON.stringify({
            "files": [],
            "references": [
              { "path": "./tsconfig.app.json" },
              { "path": "./tsconfig.node.json" }
            ]
          }, null, 2)
      }
  },
  'tsconfig.app.json': {
      file: {
          contents: JSON.stringify({
            "compilerOptions": {
              "target": "ES2020",
              "useDefineForClassFields": true,
              "lib": ["ES2020", "DOM", "DOM.Iterable"],
              "module": "ESNext",
              "skipLibCheck": true,
              "moduleResolution": "bundler",
              "allowImportingTsExtensions": true,
              "resolveJsonModule": true,
              "isolatedModules": true,
              "noEmit": true,
              "jsx": "react-jsx",
              "strict": true,
              "noUnusedLocals": true,
              "noUnusedParameters": true,
              "noFallthroughCasesInSwitch": true,
              "baseUrl": ".",
              "paths": {
                "@/*": ["./src/*"]
              }
            },
            "include": ["src"]
          }, null, 2)
      }
  },
  'tsconfig.node.json': {
      file: {
          contents: JSON.stringify({
            "compilerOptions": {
              "target": "ES2022",
              "lib": ["ES2023"],
              "module": "ESNext",
              "skipLibCheck": true,
              "moduleResolution": "bundler",
              "allowImportingTsExtensions": true,
              "isolatedModules": true,
              "moduleDetection": "force",
              "noEmit": true,
              "strict": true,
              "noUnusedLocals": true,
              "noUnusedParameters": true,
              "noFallthroughCasesInSwitch": true
            },
            "include": ["vite.config.ts"]
          }, null, 2)
      }
  }
};

const commonSrc = {
  'main.tsx': {
    file: {
      contents: `
import { StrictMode, Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'

// ErrorBoundary del preview (P0-4). Sin él, un error de render deja la pantalla
// en blanco sin pista de qué falló. Aquí se muestra un fallback neutro y se
// reporta al Studio (window.parent) el error con su componentStack real, misma
// convención plana que el resto de mensajes del preview (type + campos planos).
interface PreviewErrorBoundaryState {
  error: Error | null
  componentName: string
}

class PreviewErrorBoundary extends Component<{ children: ReactNode }, PreviewErrorBoundaryState> {
  state: PreviewErrorBoundaryState = { error: null, componentName: '' }

  static getDerivedStateFromError(error: Error): Partial<PreviewErrorBoundaryState> {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    const componentStack = info.componentStack || ''
    // Primera línea del componentStack: "    in ContactSection (created by App)"
    // (o "    at ContactSection" en versiones nuevas de React).
    const match = componentStack.match(/(?:in|at)\\s+([A-Za-z0-9_$]+)/)
    const componentName = match ? match[1] : 'un componente'
    this.setState({ componentName })
    try {
      window.parent.postMessage({
        type: 'preview-runtime-error',
        message: error.message,
        stack: error.stack || null,
        componentStack,
        componentName,
        source: 'error-boundary',
      }, '*')
    } catch {
      /* window.parent inaccesible: no romper el fallback por el reporte */
    }
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            padding: '24px',
            textAlign: 'center',
            background: '#0a0a0f',
            color: '#e5e7eb',
            fontFamily: 'system-ui, -apple-system, sans-serif',
          }}
        >
          <div style={{ fontSize: '15px', fontWeight: 600 }}>
            Something went wrong in {this.state.componentName}
          </div>
          <div style={{ fontSize: '13px', color: '#9ca3af', maxWidth: '480px' }}>
            {this.state.error.message}
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PreviewErrorBoundary>
      <App />
    </PreviewErrorBoundary>
  </StrictMode>,
)
      `
    }
  },
  'App.tsx': {
    file: {
      contents: `
import { BrowserRouter, Routes, Route } from "react-router-dom";
import Index from "./pages/Index";
import NotFound from "./pages/NotFound";
import Layout from "./components/layout/Layout";

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route index element={<Index />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;
      `
    }
  },
  'index.css': SHADCN_FILES['src/index.css'],
  'vite-env.d.ts': {
      file: {
          contents: '/// <reference types="vite/client" />'
      }
  },
  'lib': {
      directory: {
          'utils.ts': SHADCN_FILES['src/lib/utils.ts'],
          // Cliente Supabase del preview. persistSession/autoRefreshToken en false
          // son OBLIGATORIOS: el preview corre en un iframe sandbox sin
          // allow-same-origin (origen opaco), donde localStorage lanza SecurityError.
          // supabase-js persiste sesión en localStorage por defecto y reventaría al
          // construirse si no se desactiva aquí. lock en paso directo también es
          // OBLIGATORIO: GoTrueClient usa navigator.locks al inicializarse y la Web
          // Locks API está denegada en ese mismo origen opaco, lanzando SecurityError
          // antes de cualquier query. Sin sesión ni refresco no hay nada que serializar.
          'supabase.ts': {
              file: {
                  contents: `
import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const supabase = url && anonKey
  ? createClient(url, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        lock: async (_name, _acquireTimeout, fn) => await fn(),
      },
    })
  : null
                  `
              }
          }
      }
  },
  'pages': {
      directory: {
          'Index.tsx': {
              file: {
                  contents: `
const Index = () => {
  return (
    <div className="flex flex-col items-center justify-center min-h-[80vh] text-center">
      <h1 className="text-4xl font-bold mb-4">Welcome to Your New App</h1>
      <p className="text-xl text-gray-500 mb-8">
        This is a starter template with React, Tailwind, and Shadcn UI.
      </p>
      <button className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700">
        Get Started
      </button>
    </div>
  );
};

export default Index;
                  `
              }
          },
          'NotFound.tsx': {
              file: {
                  contents: `
import { Link } from "react-router-dom";

const NotFound = () => {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-gray-100">
      <div className="text-center">
        <h1 className="text-4xl font-bold text-gray-900 mb-4">404</h1>
        <p className="text-xl text-gray-600 mb-4">Oops! Page not found</p>
        <Link to="/" className="text-blue-500 hover:text-blue-700 underline">
          Return to Home
        </Link>
      </div>
    </div>
  );
};

export default NotFound;
                  `
              }
          }
      }
  },
  'components': {
      directory: {
          // CIRUGÍA P1-6 — el template ya no envía ui/ vacío: trae los 10
          // componentes shadcn de mayor uso (CAMBIO 2) y las 5 primitivas de
          // motion (CAMBIO 1). SEO.tsx (CAMBIO 3a) vive junto a ellos.
          'ui': UI_DIR,
          'motion': MOTION_DIR,
          'SEO.tsx': SEO_FILE,
          'layout': {
              directory: {
                  'Layout.tsx': {
                      file: {
                          contents: `
import { Outlet } from 'react-router-dom';
import Header from './Header';
import Footer from './Footer';

const Layout = () => {
  return (
    <div className="flex flex-col min-h-screen">
      <Header />
      <main className="flex-grow w-full">
        <Outlet />
      </main>
      <Footer />
    </div>
  );
};

export default Layout;
                          `
                      }
                  },
                  'Header.tsx': {
                      file: {
                          contents: `
import { Link } from 'react-router-dom';

const Header = () => {
  return (
    <header className="h-[var(--header-h,4.5rem)] border-b">
      <div className="container mx-auto h-full px-4 flex justify-between items-center">
        <Link to="/" className="text-xl font-bold">App Name</Link>
        <nav>
          <ul className="flex space-x-4">
            <li><Link to="/" className="hover:underline">Home</Link></li>
          </ul>
        </nav>
      </div>
    </header>
  );
};

export default Header;
                          `
                      }
                  },
                  'Footer.tsx': {
                      file: {
                          contents: `
const Footer = () => {
  return (
    <footer className="border-t bg-gray-50 mt-auto">
      <div className="container mx-auto px-4 py-6 text-center text-sm text-gray-500">
        © {new Date().getFullYear()} Your Company. All rights reserved.
      </div>
    </footer>
  );
};

export default Footer;
                          `
                      }
                  }
              }
          }
      }
  },
  'hooks': {
      directory: {
          '.gitkeep': {
              file: { contents: '' }
          }
      }
  }
};

export const TEMPLATES: Record<string, FileSystemTree> = {
  'landing-page': {
    ...commonFiles,
    src: {
      directory: {
        ...commonSrc
      }
    }
  },
  'dashboard': {
    ...commonFiles,
    src: {
      directory: {
        ...commonSrc
      }
    }
  }
};
