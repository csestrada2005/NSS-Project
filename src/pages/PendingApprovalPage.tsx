import { useAuth } from '@/contexts/AuthContext';
import { LogOut, Clock } from 'lucide-react';
import { motion } from 'framer-motion';
import { AuthFrame } from '@/components/auth/AuthFrame';

const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  dev: 'Desarrollador',
  vendedor: 'Vendedor',
  marketing: 'Marketing',
  disenadora: 'Diseñadora',
  finanzas: 'Finanzas',
  socio: 'Socio',
  cliente: 'Cliente',
};

const PendingApprovalPage = () => {
  const { signOut, profile } = useAuth();
  const pendingRole = profile?.pending_role;

  return (
    <AuthFrame>
      <div className="flex flex-col items-center max-w-lg text-center">
        <motion.div
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.2, duration: 0.5, type: 'spring' }}
          className="flex justify-center mb-8"
        >
          <Clock size={56} className="text-[#D62828] drop-shadow-[0_0_15px_rgba(214,40,40,0.5)]" />
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4, duration: 0.5 }}
          className="space-y-4 mb-8"
        >
          <h1 className="font-display text-3xl sm:text-4xl tracking-tighter text-white uppercase">
            Aprobación pendiente
          </h1>
          <p className="text-white/60 font-light text-sm sm:text-sm leading-relaxed max-w-sm mx-auto">
            Tu cuenta está pendiente de aprobación. Un administrador revisará tu solicitud pronto.
          </p>

          {pendingRole && (
            <div className="flex justify-center pt-2">
              <span className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full border-2 border-[#D62828]/40 bg-[#D62828]/10 text-[#D62828] text-xs font-medium uppercase tracking-wider">
                Solicitado: {ROLE_LABELS[pendingRole] ?? pendingRole}
              </span>
            </div>
          )}
        </motion.div>

        <motion.button
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.6, duration: 0.5 }}
          onClick={signOut}
          className="group relative flex items-center justify-center gap-3 px-8 py-3 text-sm font-medium tracking-widest uppercase text-[#D62828] transition-all hover:text-white overflow-hidden border-2 border-[#D62828] bg-transparent"
        >
          <div className="absolute inset-0 bg-[#D62828] -translate-x-full transition-transform duration-300 ease-out group-hover:translate-x-0" />
          <LogOut size={18} className="relative z-10" />
          <span className="relative z-10">Cerrar sesión</span>
        </motion.button>
      </div>
    </AuthFrame>
  );
};

export default PendingApprovalPage;
