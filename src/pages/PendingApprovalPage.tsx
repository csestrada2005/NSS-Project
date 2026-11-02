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
      <motion.div
        initial={{ opacity: 0, scale: 0.8 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: 0.2, duration: 0.5, type: 'spring' }}
        className="np-clock"
      >
        <Clock size={30} />
      </motion.div>

      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.4, duration: 0.5 }}
        className="flex flex-col items-center"
      >
        <h1 className="np-title np-title-md">Aprobación pendiente</h1>
        <p className="np-lead">
          Tu cuenta está pendiente de aprobación. Un administrador revisará tu solicitud pronto.
        </p>

        {pendingRole && (
          <span className="np-badge">Solicitado: {ROLE_LABELS[pendingRole] ?? pendingRole}</span>
        )}
      </motion.div>

      <motion.button
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.6, duration: 0.5 }}
        type="button"
        onClick={signOut}
        className="np-btn np-btn-outline"
      >
        <LogOut size={18} />
        Cerrar sesión
      </motion.button>
    </AuthFrame>
  );
};

export default PendingApprovalPage;
