import type { ReactNode } from 'react';

// Marco común de Login y selección de rol. El contenido hace scroll dentro del marco: antes las páginas eran
// `h-screen` centradas con overflow oculto, así que si no cabían se cortaban arriba (logo) y abajo (botón).
export const AuthFrame = ({ children }: { children: ReactNode }) => (
  <section className="fixed inset-0 overflow-hidden bg-[#0D0D0D]">
    <div className="absolute inset-0 bg-black/40 pointer-events-none" />
    <div className="absolute inset-0 opacity-[0.04] bg-[linear-gradient(rgba(255,255,255,0.4)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.4)_1px,transparent_1px)] bg-[size:60px_60px] pointer-events-none" />
    <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_80%_at_50%_50%,transparent_40%,rgba(10,10,10,0.85)_100%)] pointer-events-none" />

    <div className="absolute inset-0 z-10 overflow-y-auto overflow-x-hidden">
      <div className="min-h-full flex flex-col items-center justify-center px-6 pt-10 pb-12">
        <img src="/logo.png" alt="Nebu Studio" className="w-36 sm:w-52 mb-8 opacity-90 drop-shadow-2xl shrink-0" />
        {children}
      </div>
    </div>

    <div className="absolute bottom-0 left-0 right-0 z-20 h-[6px] bg-[#D62828] shadow-[0_0_16px_rgba(214,40,40,0.5),0_0_50px_rgba(214,40,40,0.15)] pointer-events-none" />
  </section>
);
