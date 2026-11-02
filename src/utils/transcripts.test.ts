import { describe, it, expect } from 'vitest';
import { transcriptMime, TRANSCRIPT_MAX_BYTES } from './transcripts';

const f = (name: string, type: string, size = 1000) => ({ name, type, size });

describe('transcriptMime', () => {
  it('acepta PDF, texto, markdown y .vtt por su tipo', () => {
    for (const t of ['application/pdf', 'text/plain', 'text/markdown', 'text/vtt']) expect(transcriptMime(f('x', t))).toBe(t);
  });

  it('cuando el navegador no da tipo (vacío u octet-stream) decide por la extensión', () => {
    expect(transcriptMime(f('llamada.vtt', ''))).toBe('text/vtt');
    expect(transcriptMime(f('Notas.MD', 'application/octet-stream'))).toBe('text/markdown');
    expect(transcriptMime(f('a.txt', ''))).toBe('text/plain');
  });

  it('rechaza otros tipos aunque la extensión parezca buena, archivos sin extensión útil, vacíos y demasiado grandes', () => {
    expect(transcriptMime(f('virus.txt', 'application/x-msdownload'))).toBeNull();
    expect(transcriptMime(f('foto.png', 'image/png'))).toBeNull();
    expect(transcriptMime(f('sin-extension', ''))).toBeNull();
    expect(transcriptMime(f('a.vtt', '', 0))).toBeNull();
    expect(transcriptMime(f('a.pdf', 'application/pdf', TRANSCRIPT_MAX_BYTES + 1))).toBeNull();
    expect(transcriptMime(f('a.pdf', 'application/pdf', TRANSCRIPT_MAX_BYTES))).toBe('application/pdf');
  });
});
