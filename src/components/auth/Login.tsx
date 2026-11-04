import { useState, useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { motion } from 'framer-motion';
import NebuLoader, { NEBU_LOADER_FULL } from '../brand/NebuLoader';
import { AuthFrame, AuthSplash } from './AuthFrame';

// Animación de texto y trazo de pincel (estilo «papel y tinta»: neoPaper.css, sección de las páginas de entrada).
const SumiHeroReveal = () => {
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    const t1 = setTimeout(() => setPhase(1), 200);
    const t2 = setTimeout(() => setPhase(2), 900);
    const t3 = setTimeout(() => setPhase(3), 1150);
    return () => [t1, t2, t3].forEach(clearTimeout);
  }, []);

  const pathMain = "M 6 7 Q 70 4 140 8 T 290 7 T 440 8 T 592 7";
  const pathThin = "M 4 9 Q 70 6 140 10 T 290 9 T 440 10 T 594 9";

  return (
    <div className="relative select-none flex flex-col items-center">
      <motion.p
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: phase >= 1 ? 1 : 0, y: phase >= 1 ? 0 : 10 }}
        transition={{ duration: 0.5 }}
        className="np-kicker"
      >
        System
      </motion.p>

      <div className="relative inline-block text-center" style={{ fontSize: "clamp(2.4rem, 8vw, 4.6rem)", lineHeight: 1 }}>
        <span className="np-title block" style={{ opacity: 0.1 }}>NEBU STUDIO</span>
        <motion.div
          className="absolute top-0 left-0 h-full w-full overflow-hidden"
          initial={{ clipPath: "inset(0 100% 0 0)" }}
          animate={{ clipPath: phase >= 1 ? "inset(0 0% 0 0)" : "inset(0 100% 0 0)" }}
          transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
        >
          <span className="np-title block">NEBU STUDIO</span>
        </motion.div>
      </div>

      <div className="w-full flex justify-center mt-1 z-10">
        <svg viewBox="0 0 600 22" className="w-[80%] max-w-[576px]">
          <motion.path d={pathMain} stroke="#D62828" strokeWidth="3.8" fill="none" initial={{ pathLength: 0, opacity: 0 }} animate={phase >= 3 ? { pathLength: 1, opacity: 0.9 } : { pathLength: 0, opacity: 0 }} transition={{ duration: 0.6, ease: "easeOut" }} />
          <motion.path d={pathThin} stroke="#D62828" strokeWidth="1.6" fill="none" initial={{ pathLength: 0, opacity: 0 }} animate={phase >= 3 ? { pathLength: 1, opacity: 0.5 } : { pathLength: 0, opacity: 0 }} transition={{ duration: 0.6, delay: 0.1, ease: "easeOut" }} />
        </svg>
      </div>
    </div>
  );
};

export const Login = () => {
  const { signInWithGoogle, loading } = useAuth();

  if (loading) {
    return (
      <AuthSplash>
        <NebuLoader size={NEBU_LOADER_FULL} />
      </AuthSplash>
    );
  }

  return (
    <AuthFrame owl="lg">
      <div className="flex flex-col items-center">
        <SumiHeroReveal />

        <motion.p
          className="np-lead"
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 1.5, duration: 0.6 }}
        >
          Bienvenido a Nebu Studio System, tu constructor y administrador personalizado
        </motion.p>

        <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.8, duration: 0.6 }}>
          <button type="button" className="np-btn np-btn-primary" onClick={() => signInWithGoogle()}>
            Entrar con Google
          </button>
        </motion.div>
        <p className="mt-6 text-xs opacity-70">
          <a href="/privacidad" className="underline">Privacidad</a> · <a href="/terminos" className="underline">Términos</a>
        </p>
      </div>
    </AuthFrame>
  );
};
