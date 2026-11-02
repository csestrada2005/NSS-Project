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
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2, duration: 0.5 }}
        className="flex flex-col items-center"
      >
        <h1 className="np-title np-title-md">Bienvenido a NEBU</h1>
        <p className="np-lead">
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
            className="np-roles"
            role="radiogroup"
            aria-label="Rol"
          >
            {ROLES.map((role) => {
              const Icon = role.icon;
              const isSelected = selected === role.id;
              return (
                <button
                  key={role.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  data-on={isSelected}
                  onClick={() => setSelected(role.id)}
                  className="np-chip"
                >
                  <span className="np-chip-ico"><Icon size={20} /></span>
                  <span>
                    <span className="np-chip-name">{role.title}</span>
                    <span className="np-chip-desc">{role.description}</span>
                  </span>
                </button>
              );
            })}
          </motion.div>

          <motion.button
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.5, duration: 0.5 }}
            type="button"
            onClick={handleContinue}
            disabled={!selected || submitting}
            className="np-btn np-btn-primary"
          >
            {submitting ? 'Guardando...' : 'Continuar'}
          </motion.button>
        </>
      )}

      <button type="button" onClick={signOut} className="np-textbtn">
        <LogOut size={14} />
        Cerrar sesión
      </button>
    </AuthFrame>
  );
};

export default RoleSelectionPage;
