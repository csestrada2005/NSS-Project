import { cornersAreLight } from './baseBackground.js';

/**
 * E-B: ¿el fondo de la imagen es claro y opaco? Se miden las 4 esquinas en el navegador (un canvas pequeño); no cuesta llamadas.
 * Cualquier fallo (formato que el navegador no abre, sin canvas) cuenta como «no»: sin marca el sitio queda como hoy.
 */
export async function imageHasLightBackground(file: File): Promise<boolean> {
  try {
    const bmp = await createImageBitmap(file);
    const w = Math.max(2, Math.min(bmp.width, 64));
    const h = Math.max(2, Math.min(bmp.height, 64));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(bmp, 0, 0, w, h);
    const px = (x: number, y: number) => Array.from(ctx.getImageData(x, y, 1, 1).data);
    return cornersAreLight([px(0, 0), px(w - 1, 0), px(0, h - 1), px(w - 1, h - 1)]);
  } catch {
    return false;
  }
}
