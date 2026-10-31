import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aestheticTone, toneFromReading, backgroundForFromReading, majorityTone, resolveBaseBackground, cornersAreLight } from '../src/utils/baseBackground.js';

// 6E · E-B: el texto REAL del brief de Priority (Priority_Brief_Landing_Page.pdf).
const PRIORITY_BRIEF = [
  'Azul marino -- Pantone 5395 C',
  'HEX 081F2C — Uso: fondos, texto principal, seriedad',
  'HEX 59CBE8 — Uso: acentos, íconos, llamadas a la acción',
  '• Estética general: limpia, moderna, con mucho espacio en blanco, ilustraciones lineales sutiles (como',
  '• Un llamado a la acción claro (por ejemplo, "Cuéntanos qué necesitas proteger") que dirija al formulario.',
  '• No colocar el logotipo sobre fondos o "plastas" no establecidas en el manual.',
].join('\n');

test('E-B: el brief de Priority («limpia… espacio en blanco») da fondo CLARO aunque el azul marino diga «Uso: fondos»', () => {
  assert.equal(aestheticTone(PRIORITY_BRIEF), 'light');
  const r = resolveBaseBackground({ requested: 'none', material: PRIORITY_BRIEF, docTones: [], brandBackground: 'dark' });
  assert.deepEqual(r, { base: 'light', source: 'estetica', brandBgDemoted: true });
});

test('«un llamado a la acción claro» NO es una estética clara; un negocio de limpieza tampoco', () => {
  assert.equal(aestheticTone('Un llamado a la acción claro y un formulario. Servicio de limpieza de oficinas.'), null);
  assert.equal(aestheticTone('Diseño sobrio, fondo oscuro y elegante. Estilo cinematográfico.'), 'dark');
});

test('el orden: el pedido > la estética > las piezas del cliente > el color de marca > la dirección', () => {
  assert.equal(resolveBaseBackground({ requested: 'dark', material: PRIORITY_BRIEF, docTones: ['light'], brandBackground: 'light' }).source, 'pedido');
  assert.equal(resolveBaseBackground({ requested: 'none', material: PRIORITY_BRIEF, docTones: ['dark', 'dark'], brandBackground: 'dark' }).base, 'light');
  // sin palabras de estética: manda la mayoría de las piezas (folleto y servicios blancos, manual oscuro)
  const pieces = resolveBaseBackground({ requested: 'none', material: 'Servicios de seguros', docTones: ['light', 'light', 'dark'], brandBackground: 'dark' });
  assert.deepEqual(pieces, { base: 'light', source: 'piezas', brandBgDemoted: true });
  // empate de piezas: ya no decide, sigue el color de marca
  assert.equal(resolveBaseBackground({ docTones: ['light', 'dark'], brandBackground: 'dark' }).source, 'marca');
  assert.deepEqual(resolveBaseBackground({}), { base: null, source: 'direccion', brandBgDemoted: false });
});

test('las líneas TONE y FOR del lector, y la mayoría estricta', () => {
  assert.equal(toneFromReading('texto\nTONE: light'), 'light');
  assert.equal(toneFromReading('texto sin línea'), null);
  assert.equal(backgroundForFromReading('Logo claro.\nFOR: dark\nKIND: logo\nALT: x'), 'dark');
  assert.equal(majorityTone(['light', 'dark', 'dark']), 'dark');
  assert.equal(majorityTone(['light', 'dark']), null);
});

test('esquinas: fondo claro y opaco sí; recortado (transparente) o de color no', () => {
  const white = [255, 255, 255, 255];
  assert.equal(cornersAreLight([white, white, white, white]), true);
  assert.equal(cornersAreLight([white, white, white, [255, 255, 255, 0]]), false); // PNG recortado
  assert.equal(cornersAreLight([white, white, white, [8, 31, 44, 255]]), false); // navy
  assert.equal(cornersAreLight([white]), false);
});

test('una frase FUERTE («fondo oscuro») pesa más que una suave («limpio»): una fuerte le gana a dos suaves', () => {
  assert.equal(aestheticTone('Estética limpia y limpia, con fondo oscuro.'), 'dark');
  assert.equal(aestheticTone('Diseño oscuro y oscuro, con espacio en blanco.'), 'light');
  // sin frases fuertes, mandan las suaves como antes
  assert.equal(aestheticTone('Estética limpia y clara.'), 'light');
});
