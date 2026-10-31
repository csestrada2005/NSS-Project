import type { PhotoRole } from './clientPhotos.js';
export type MaterialRoleChoice = 'auto' | 'logo' | 'inspiration' | 'other';
export type MaterialKind = 'photo' | 'illustration' | 'logo' | 'screenshot';
export interface MaterialChoice { role: MaterialRoleChoice; note?: string; lightBg?: boolean; svg?: string }
export const DARK_LOGO_NOTE: string;
export const MATERIAL_ROLE_CHOICES: MaterialRoleChoice[];
export function pngHasAlpha(bytes: Uint8Array | ArrayLike<number>): boolean;
export function readerFileHint(f: { name: string; mime?: string; alpha?: boolean }): string;
export function kindFromReading(text: string | null | undefined): MaterialKind | null;
export function kindFromName(name: string): MaterialKind;
export function rolesFromKind(kind: MaterialKind | null): string[];
export function seedMaterialUploads<M extends { id: string; kind: string; mime_type?: string; original_name: string; public_url: string; width?: number | null; height?: number | null }, E extends { assetId: string }>(
  material: M[], choices: Record<string, MaterialChoice> | undefined, readings: Map<string, string>, unreadableIds?: Set<string> | string[], existing?: E[],
): (E | (ReturnType<typeof uploadForMaterial>))[];
export function uploadForMaterial<B extends { assetId: string; url: string; name: string }>(base: B, choice: MaterialChoice | undefined, kind: MaterialKind | null): (B & { roles: PhotoRole[]; note: string; lightBg?: boolean; svg?: string; points?: { label: string; x: number; y: number }[] }) | null;
