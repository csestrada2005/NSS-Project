/** Type surface for src/services/kits/catalog.js (plain JS so node tests import it). 2026-10-14. */
export interface KitContract {
  what: string;
  props: string;
  where: string;
  whenNot: string;
}
export interface KitVersion {
  version: string;
  content: string;
  contract: KitContract;
}
export interface KitPiece extends KitVersion {
  id: string;
  kit: string;
  path: string;
  importPath: string;
  requires: string[];
  history: KitVersion[];
}
export const KIT_PIECES: KitPiece[];
export const FIRMA_BY_DIRECTION: Record<string, string[]>;
export const KIT_MANIFEST_PATH: string;
