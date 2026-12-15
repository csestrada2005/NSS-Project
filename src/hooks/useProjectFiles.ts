/**
 * useProjectFiles — manages Map<string, string> as the in-memory file state,
 * backed by the forge_files Supabase table.
 *
 * Schema: forge_files(project_id uuid, path text, content text)
 * Unique constraint: (project_id, path)
 */

import { useState, useRef, useCallback } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseService } from '../services/SupabaseService';
import { wyrdToast as toast } from '../utils/wyrdToast';
import { t } from '../i18n/forge/lang';
import { stripDataOid } from '../utils/stripDataOid';
import { normalizeBrandVars, repairThemeAliases } from '../utils/normalizeBrandVars';

// Persistence normalizers, composed at every forge_files write path. Both are
// deterministic backstops applied to the content JUST before it is upserted:
//  - normalizeBrandVars: rewrite invalid brand-var color syntax
//    ([color:var(--brand-x)] / bare var(--brand-x)) to hsl(var(--brand-x)).
//  - stripDataOid: remove Visual-mode preview instrumentation.
// The in-memory Map keeps the raw content (so the live preview / Visual mode
// still work); only what hits forge_files goes through this funnel.
const persistContent = (content: string): string =>
  stripDataOid(normalizeBrandVars(content));

// 6E-F · Y6: un guardado que la base corta por tiempo (57014) o por un error del servidor (5xx) se reintenta; si aun así falla,
// el dueño lo ve (antes solo quedaba en la consola y el archivo —package.json— se perdía sin que nadie lo supiera).
export const SAVE_RETRY_DELAYS_MS = [500, 1500, 3000];
const RETRYABLE_CODES = new Set(['57014', '40001', '40P01', '08006', '53300']);
const isRetryable = (error: { code?: string; message?: string }, status?: number): boolean =>
  RETRYABLE_CODES.has(String(error.code ?? '')) || (typeof status === 'number' && (status >= 500 || status === 0))
  || /failed to fetch|network|timeout/i.test(String(error.message ?? ''));

/** Guarda una fila. Devuelve null si se guardó, o el último error. `isCurrent`: false cuando ya hay un guardado más nuevo del mismo archivo. */
async function upsertWithRetry(
  supabase: SupabaseClient,
  row: { project_id: string; path: string; content: string },
  isCurrent: () => boolean = () => true,
  delays: number[] = SAVE_RETRY_DELAYS_MS,
): Promise<{ code?: string; message?: string } | null> {
  for (let attempt = 0; ; attempt++) {
    const { error, status } = await supabase.from('forge_files').upsert(row, { onConflict: 'project_id,path' });
    if (!error) return null;
    if (attempt >= delays.length || !isRetryable(error, status)) return error;
    if (!isCurrent()) return null;
    console.warn(`[useProjectFiles] guardado de ${row.path} falló (${error.code ?? status}); reintento ${attempt + 1} de ${delays.length}`);
    await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
    if (!isCurrent()) return null;
  }
}

/** El guardado no se logró ni con reintentos: aviso visible con el nombre del archivo. */
function reportSaveFailed(path: string, error: { code?: string; message?: string }) {
  console.error('[useProjectFiles] Failed to save file:', path, error);
  toast.error(t('studio.toast.fileNotSaved', { file: path }), { duration: Infinity });
}

export interface UseProjectFilesReturn {
  files: Map<string, string>;
  isLoading: boolean;
  loadFromSupabase: (projectId: string) => Promise<void>;
  saveFile: (path: string, content: string) => Promise<void>;
  deleteFile: (path: string) => Promise<void>;
  /** C2: quita un archivo solo de la lista local (el servidor ya lo borró). */
  removeLocalFile: (path: string) => void;
  updateLocalFile: (path: string, content: string) => void;
  flushPendingWrites: () => Promise<void>;
}

export function useProjectFiles(): UseProjectFilesReturn {
  const [files, setFiles] = useState<Map<string, string>>(new Map());
  const [isLoading, setIsLoading] = useState(false);

  // Store the active project id so that saveFile / deleteFile can use it
  // without needing it passed as a parameter every time.
  const activeProjectId = useRef<string | null>(null);

  const debounceTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const pendingWrites = useRef<Map<string, string>>(new Map());
  const writeVersion = useRef<Map<string, number>>(new Map());

  const supabase = SupabaseService.getInstance().client;

  /** Fetch all forge_files rows for the project and populate the local Map. */
  const loadFromSupabase = useCallback(async (projectId: string) => {
    console.log('[useProjectFiles] LOAD PROJECT', { newProjectId: projectId,
      previousProjectId: activeProjectId.current,
      leftoverPending: [...pendingWrites.current.keys()] });
    activeProjectId.current = projectId;
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('forge_files')
        .select('path, content')
        .eq('project_id', projectId);

      if (error) {
        console.error('[useProjectFiles] Failed to load files:', error);
        return;
      }

      const map = new Map<string, string>();
      if (data) {
        for (const row of data) {
          map.set(row.path, row.content ?? '');
        }
      }
      // 2026-10-19 (Samuel): el normalizador viejo guardó src/theme.css con sus alias envueltos
      // en hsl() (sin velo ni fondos al volver a abrir). Se repara al abrir, sin IA, y se guarda.
      const theme = map.get('src/theme.css');
      const repaired = typeof theme === 'string' ? repairThemeAliases(theme) : null;
      if (repaired && repaired.count > 0) {
        map.set('src/theme.css', repaired.css);
        console.log(`[Tema] reparado al abrir: ${repaired.count} alias de color guardados con hsl() de más`);
        void upsertWithRetry(supabase, { project_id: projectId, path: 'src/theme.css', content: repaired.css });
      }
      setFiles(map);
    } catch (e) {
      console.error('[useProjectFiles] Unexpected error:', e);
    } finally {
      setIsLoading(false);
    }
  }, [supabase]);

  /** Upsert a single file to Supabase and update the local Map. */
  const saveFile = useCallback(async (path: string, content: string) => {
    const projectId = activeProjectId.current;
    console.log('[useProjectFiles] saveFile queued', { projectId, path });
    if (!projectId) {
      console.warn('[useProjectFiles] saveFile called before loadFromSupabase — no projectId');
      return;
    }

    // Optimistically update local state first
    setFiles(prev => new Map(prev).set(path, content));

    pendingWrites.current.set(path, content);

    const thisVersion = (writeVersion.current.get(path) ?? 0) + 1;
    writeVersion.current.set(path, thisVersion);

    const existingTimer = debounceTimers.current.get(path);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    const timer = setTimeout(async () => {
      debounceTimers.current.delete(path);
      pendingWrites.current.delete(path);

      if (writeVersion.current.get(path) !== thisVersion) return;

      console.log('[useProjectFiles] upsert firing', { projectId, path });

      // Persistence funnel — normalize brand-var color syntax + strip data-oid
      // before the row reaches forge_files (see persistContent above).
      const error = await upsertWithRetry(
        supabase,
        { project_id: projectId, path, content: persistContent(content) },
        () => writeVersion.current.get(path) === thisVersion,
      );

      if (error) {
        reportSaveFailed(path, error);
      } else {
        if ((path.endsWith('.tsx') || path.endsWith('.ts')) && (path.startsWith('src/components/') || path.startsWith('src/pages/'))) {
          window.dispatchEvent(new CustomEvent('forge:file-saved', {
            detail: { path, projectId: activeProjectId.current }
          }));
        }
      }
    }, 1500);

    debounceTimers.current.set(path, timer);
  }, [supabase]);

  const flushPendingWrites = useCallback(async (): Promise<void> => {
    const promises: Promise<void>[] = [];
    const projectId = activeProjectId.current;
    console.log('[useProjectFiles] FLUSH', { projectId,
      pending: [...pendingWrites.current.keys()] });
    if (!projectId) return;

    for (const [path, timer] of debounceTimers.current.entries()) {
      clearTimeout(timer);
      const content = pendingWrites.current.get(path);
      if (content !== undefined) {
        promises.push(
          (async () => {
            // Persistence funnel — same normalize + strip as the debounced
            // saveFile path (see persistContent above).
            const error = await upsertWithRetry(supabase, { project_id: projectId, path, content: persistContent(content) });
            if (error) {
              reportSaveFailed(path, error);
            } else {
              if ((path.endsWith('.tsx') || path.endsWith('.ts')) && (path.startsWith('src/components/') || path.startsWith('src/pages/'))) {
                window.dispatchEvent(new CustomEvent('forge:file-saved', {
                  detail: { path, projectId: activeProjectId.current }
                }));
              }
            }
          })()
        );
      }
    }
    debounceTimers.current.clear();
    pendingWrites.current.clear();
    await Promise.all(promises);
  }, [supabase]);

  /** Delete a file from Supabase and remove it from the local Map. */
  const deleteFile = useCallback(async (path: string) => {
    const projectId = activeProjectId.current;
    if (!projectId) return;

    setFiles(prev => {
      const next = new Map(prev);
      next.delete(path);
      return next;
    });

    const { error } = await supabase
      .from('forge_files')
      .delete()
      .eq('project_id', projectId)
      .eq('path', path);

    if (error) {
      console.error('[useProjectFiles] Failed to delete file:', path, error);
    }
  }, [supabase]);

  /**
   * Update the local Map only — does NOT hit Supabase.
   * Used for rapid AI streaming updates where we want the preview to refresh
   * immediately while a separate save is debounced/queued.
   */
  const updateLocalFile = useCallback((path: string, content: string) => {
    setFiles(prev => new Map(prev).set(path, content));
  }, []);

  const removeLocalFile = useCallback((path: string) => {
    setFiles(prev => { const next = new Map(prev); next.delete(path); return next; });
  }, []);

  return { files, isLoading, loadFromSupabase, saveFile, deleteFile, updateLocalFile, removeLocalFile, flushPendingWrites };
}
