import { motion } from 'framer-motion';
import { X } from 'lucide-react';
import { WyrdOwlBot } from '../brand/WyrdOwlBot';
import { useForgeLang } from '@/i18n/forge/useForgeLang';

/**
 * El búho avisa "Tienes algo pendiente" (2026-10-13, Samuel). Aparece abajo
 * al centro cuando hay una migración esperando "Aplicar" y el chat está
 * cerrado: un usuario nuevo que no ve sus tablas en el esquema sabe que no es
 * un error, sino que falta aprobarlas. Pulsarlo abre el chat, donde está la
 * tarjeta. La × lo esconde hasta que llegue otra propuesta.
 */
export function PendingOwlNudge({ onOpen, onDismiss }: { onOpen: () => void; onDismiss: () => void }) {
  const { t } = useForgeLang();
  return (
    // El centrado va en un contenedor aparte: framer-motion escribe su propio
    // transform y pisaría un translate-x de Tailwind.
    <div className="fixed inset-x-0 bottom-6 z-[55] flex justify-center px-4 pointer-events-none">
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 24 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
      className="pointer-events-auto flex items-end gap-3 max-w-full"
      role="status"
    >
      <div className="shrink-0">
        <WyrdOwlBot size={88} state="speaking" title="Wyrd" />
      </div>
      <div className="relative mb-10 rounded-2xl border border-primary/50 bg-card shadow-lg shadow-black/40 pl-4 pr-9 py-3 min-w-0">
        {/* Pico del globo, hacia el búho */}
        <span
          aria-hidden="true"
          className="absolute -left-2 bottom-4 h-4 w-4 rotate-45 border-b border-l border-primary/50 bg-card"
        />
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t('common.close')}
          className="absolute top-2 right-2 p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
        >
          <X size={14} />
        </button>
        <p className="text-base font-semibold text-foreground">{t('pending.title')}</p>
        <p className="text-sm text-muted-foreground mt-0.5">{t('pending.body')}</p>
        <button
          type="button"
          onClick={onOpen}
          className="mt-2 inline-flex items-center rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary/90 transition-colors"
        >
          {t('pending.open')}
        </button>
      </div>
    </motion.div>
    </div>
  );
}
