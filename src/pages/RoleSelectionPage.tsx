import { useState } from 'react';
import { Code2, Briefcase, Megaphone, Palette, Wallet, LogOut } from 'lucide-react';
import { motion } from 'framer-motion';
import { useAuth } from '@/contexts/AuthContext';
import { SupabaseService } from '@/services/SupabaseService';
import { isTeamEmail, TEAM_DOMAIN } from '@/utils/roleAccess';
import { AuthFrame } from '@/components/auth/AuthFrame';
import { toast } from 'sonner';

// Sólo roles de equipo que se piden aquí. `admin` y `socio` se asignan a mano en la base de datos, y los clientes de
// Nebu no eligen rol: un admin los invita a su proyecto.
type RoleOption = 'dev' | 'vendedor' | 'marketing' | 'disenadora' | 'finanzas';

const ROLES: {
  id: RoleOption;
  icon: React.ElementType;
  title: string;
  description: string;
}[] = [
  { id: 'vendedor', icon: Briefcase, title: 'Vendedor', description: 'Leads, deals y cobros' },
  { id: 'dev', icon: Code2, title: 'Desarrollador', description: 'Construye y administra proyectos' },
  { id: 'marketing', icon: Megaphone, title: 'Marketing', description: 'Contenido, campañas y métricas' },
  { id: 'disenadora', icon: Palette, title: 'Diseñadora', description: 'Ideas y recursos de diseño' },
  { id: 'finanzas', icon: Wallet, title: 'Finanzas', description: 'Costos, ingresos y pagos' },
];

const RoleSelectionPage = () => {
  const { user, signOut } = useAuth();
  const [selected, setSelected] = useState<RoleOption | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const teamEmail = isTeamEmail(user?.email);

  const handleContinue = async () => {
    if (!selected || !user || !teamEmail) return;
    setSubmitting(true);

    try {
      const supabase = SupabaseService.getInstance().client;

      // Sólo se PIDE el rol: el admin lo concede desde el servidor (y allí se vuelve a exigir el correo Nebu).
      const { error } = await supabase
        .from('profiles')
        .update({ pending_role: selected })
        .eq('id', user.id);

      if (error) throw error;

      // Force a page reload so AuthContext re-fetches the updated profile
      window.location.reload();
    } catch (err) {
      console.error('[RoleSelectionPage] submit error:', err);
      toast.error('Algo salió mal. Inténtalo de nuevo.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthFrame>
      <div className="flex flex-col items-center max-w-3xl w-full text-center">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2, duration: 0.5 }}
          className="mb-8"
        >
          <h1 className="font-display text-3xl sm:text-4xl tracking-tighter text-white uppercase">
            Bienvenido a NEBU
          </h1>
          <p className="text-white/50 text-sm mt-2 max-w-md mx-auto">
            {teamEmail
              ? '¿Cuál es tu rol?'
              : `No puedes pedir un rol con este correo. Los roles de equipo requieren un correo @${TEAM_DOMAIN}. Si eres cliente, pide a tu contacto en Nebu la invitación a tu proyecto.`}
          </p>
        </motion.div>

        {teamEmail && (
          <>
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3, duration: 0.5 }}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 w-full mb-8"
            >
              {ROLES.map((role) => {
                const Icon = role.icon;
                const isSelected = selected === role.id;
                return (
                  <button
                    key={role.id}
                    onClick={() => setSelected(role.id)}
                    className={`flex flex-col items-center gap-4 p-6 rounded-sm border-2 transition-all duration-200 text-left group hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[3px_3px_0_rgba(214,40,40,0.4)] ${
                      isSelected
                        ? 'border-[#D62828] bg-[#D62828]/10 text-white'
                        : 'border-white/10 bg-white/[0.03] text-white/60 hover:border-white/30 hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    <div
                      className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                        isSelected ? 'bg-[#D62828]/20' : 'bg-white/5 group-hover:bg-white/10'
                      }`}
                    >
                      <Icon
                        size={22}
                        className={isSelected ? 'text-[#D62828]' : 'text-white/50 group-hover:text-white/80'}
                      />
                    </div>
                    <div className="text-center">
                      <p className={`font-semibold text-sm uppercase tracking-wide ${isSelected ? 'text-white' : ''}`}>{role.title}</p>
                      <p className="text-xs mt-1 text-white/40 leading-relaxed">{role.description}</p>
                    </div>
                  </button>
                );
              })}
            </motion.div>

            <motion.button
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.5, duration: 0.5 }}
              onClick={handleContinue}
              disabled={!selected || submitting}
              className="group relative flex items-center justify-center gap-3 px-10 py-3 text-sm font-medium tracking-widest uppercase overflow-hidden border-2 border-[#D62828] bg-transparent transition-all disabled:opacity-30 disabled:cursor-not-allowed enabled:text-[#D62828] enabled:hover:text-white"
            >
              <div className="absolute inset-0 bg-[#D62828] -translate-x-full transition-transform duration-300 ease-out group-enabled:group-hover:translate-x-0" />
              <span className="relative z-10">{submitting ? 'Guardando...' : 'Continuar'}</span>
            </motion.button>
          </>
        )}

        <button
          onClick={signOut}
          className="mt-6 flex items-center gap-2 text-xs text-white/30 hover:text-white/60 transition-colors"
        >
          <LogOut size={13} />
          Cerrar sesión
        </button>
      </div>
    </AuthFrame>
  );
};

export default RoleSelectionPage;
