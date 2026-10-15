/** Type surface for src/utils/kitMaterialize.js (plain JS so node tests import it). 2026-10-14. */
import type { KitPiece } from '../services/kits/catalog';

export interface KitManifestEntry {
  status: 'installed' | 'customized' | 'conflict';
  version?: string;
  hash: string;
}
export interface KitManifest {
  version: number;
  pieces: Record<string, KitManifestEntry>;
}
export function kitHash(content: string): string;
export function readKitManifest(files: Map<string, string>, manifestPath: string): KitManifest | null;
export function rebuildKitManifest(files: Map<string, string>, catalog: KitPiece[]): KitManifest;
export function designDirectionOf(files: Map<string, string>): string | null;
export function offeredKitPieces(p: {
  designMd?: string;
  direction: string | null;
  request: string;
  catalog: KitPiece[];
  byDirection: Record<string, string[]>;
}): KitPiece[];
export function buildKitContractsNote(
  offered: KitPiece[],
  files: Map<string, string>,
  manifestPath: string,
  catalog: KitPiece[],
): string;
export function materializeKits(
  files: Map<string, string>,
  catalog: KitPiece[],
  manifestPath: string,
): { files: Map<string, string>; added: string[]; conflicts: string[]; customized: string[]; manifestChanged: boolean };
