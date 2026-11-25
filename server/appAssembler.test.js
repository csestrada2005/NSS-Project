import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODULES, MODULE_MANIFEST_PATH } from '../src/services/modules/catalog.js';
import { compileFiles } from './compiler.js';

const page = (name) => `const ${name} = () => <main>${name}</main>;\nexport default ${name};\n`;
const base = (extra = {}) => new Map(Object.entries({
  'src/main.tsx': "import React from 'react';\nimport ReactDOM from 'react-dom/client';\nimport App from './App';\nReactDOM.createRoot(document.getElementById('root')).render(<App />);\n",
  'src/components/layout/Layout.tsx': "import { Outlet } from 'react-router-dom';\nexport default function Layout() { return <div><Outlet /></div>; }\n",
  'src/pages/Index.tsx': page('Index'),
  'src/pages/NotFound.tsx': page('NotFound'),
  ...extra,
}));

const HEADER = `export default function Header() {
  return (
    <nav>
      <ul>
        <li><Link to="/" className="x">Inicio</Link></li>
        <li><Link to="/servicios" className="x">Servicios</Link></li>
        <li><Link to="/guias" className="x">Guías</Link></li>
        <li><a href="/#panes">Panes</a></li>
        <li><a href="https://instagram.com/x">IG</a></li>
        <li><a href="/menu.pdf">Menú</a></li>
        <li><Link to="/aboutus">Nosotros</Link></li>
      </ul>
    </nav>
  );
}`;
const FOOTER = `const links = [
  { label: 'Servicios', href: '/servicios' },
  { label: 'Guías', href: '/guias' },
  { label: 'Contacto', href: '#contacto' },
];
export default function Footer() { return <footer>{links.map((l) => <a key={l.href} href={l.href}>{l.label}</a>)}</footer>; }`;

// Caso A del check (2026-10-20): la IA llamó NosotrosPage.tsx / ContactoPage.tsx y el menú dice /nosotros y /contacto.
const NAV_A = `export default function Header() {
  return (<nav><ul>
    <li><Link to="/">Inicio</Link></li>
    <li><Link to="/nosotros">Nosotros</Link></li>
    <li><Link to="/contacto">Contacto</Link></li>
  </ul></nav>);
}`;
import { resolveAnswers } from '../src/utils/questionQueue.js';

test('cola de preguntas: "sí" contesta la de páginas caídas; "no" la saca; con el carrito en cola se distingue por la palabra', () => {
  const pages = { id: 'pages:src/pages/Guias.tsx', text: 'La página Guías no se pudo generar. ¿La intento otra vez?', action: 'x', short: 'las páginas' };
  assert.deepEqual(resolveAnswers('sí', [pages]).answers, [{ id: pages.id, yes: true }]);
  assert.deepEqual(resolveAnswers('no, gracias', [pages]).answers, [{ id: pages.id, yes: false }]);
  const cart = { id: 'cart', text: '¿carrito?', action: 'y', short: 'el carrito' };
  assert.deepEqual(resolveAnswers('sí a la página, no al carrito', [cart, pages]).answers,
    [{ id: 'cart', yes: false }, { id: pages.id, yes: true }]);
});
