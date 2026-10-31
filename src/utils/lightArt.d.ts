/** Type surface for src/utils/lightArt.js (6E · E-B). */
export function fileNameOf(url: string): string;
export function lightBgPhotos(designMd: string): { url: string; roles: string[]; note: string }[];
export function lightArtCss(designMd: string): string;
export function applyLightArt(files: Map<string, string>): Map<string, string>;
