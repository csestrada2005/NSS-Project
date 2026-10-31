/** Type surface for src/utils/clientPhotos.js (2026-10-15). */
export type PhotoRole = 'hero' | 'gallery' | 'team' | 'product' | 'place' | 'screenshot' | 'logo' | 'illustration';
export interface ClientUpload {
  assetId: string;
  url: string;
  name: string;
  width: number | null;
  height: number | null;
  roles: PhotoRole[];
  note: string;
  /** E-B: el fondo de la imagen es claro y opaco (esquinas medidas al subirla). */
  lightBg?: boolean;
  /** E-D: el texto del SVG que el navegador leyó al subirlo (solo formas simples con trazos; ver svgSignature.js). */
  svg?: string;
  /** E-D: posiciones de los íconos de una imagen ancha, tal como las devolvió el lector. */
  points?: { label: string; x: number; y: number }[];
  /** Lo que la IA vio en una foto sin etiqueta (lectura en la pausa). */
  reading?: string;
}
export const PHOTO_ROLES: PhotoRole[];
export const HERO_MIN_WIDTH: number;
export const MAX_UNTAGGED_READS: number;
export const GALLERY_MIN: number;
export const LIGHT_BG_MARK: string;
export function heroWarning(size: { width: number | null; height: number | null }): null | 'small' | 'portrait';
export function rolesOf(u: { roles?: string[] }): string[];
export function clientPhotosBlock(uploads: ClientUpload[] | undefined): string;
export function parseClientPhotos(designMd: string): { url: string; roles: string[]; note: string }[];
export function logoShown(files: Map<string, string>, siteLogo?: string | null): boolean;
export function clientPhotosWithRole(designMd: string, role: string): { url: string; roles: string[]; note: string }[];
