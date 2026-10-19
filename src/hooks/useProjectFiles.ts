/**
 * useProjectFiles — manages Map<string, string> as the in-memory file state,
 * backed by the forge_files Supabase table.
 *
 * Schema: forge_files(project_id uuid, path text, content text)
 * Unique constraint: (project_id, path)
 */

import { useState, useRef, useCallback } from 'react';
import { SupabaseService } from '../services/SupabaseService';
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

export interface UseProjectFilesReturn {
  files: Map<string, string>;
  isLoading: boolean;
  loadFromSupabase: (projectId: string) => Promise<void>;
  saveFile: (path: string, content: string) => Promise<void>;
  deleteFile: (path: string) => Promise<void>;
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
        void supabase.from('forge_files').upsert(
          { project_id: projectId, path: 'src/theme.css', content: repaired.css },
          { onConflict: 'project_id,path' },
        );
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
      const { error } = await supabase
        .from('forge_files')
        .upsert(
          { project_id: projectId, path, content: persistContent(content) },
          { onConflict: 'project_id,path' }
        );

      if (error) {
        console.error('[useProjectFiles] Failed to save file:', path, error);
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
            const { error } = await supabase
              .from('forge_files')
              .upsert(
                { project_id: projectId, path, content: persistContent(content) },
                { onConflict: 'project_id,path' }
              );
            if (error) {
              console.error('[useProjectFiles] Failed to save file on flush:', path, error);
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

  return { files, isLoading, loadFromSupabase, saveFile, deleteFile, updateLocalFile, flushPendingWrites };
}
