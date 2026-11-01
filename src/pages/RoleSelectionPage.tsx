import { useState } from 'react';
import { Shield, Code2, Briefcase, Megaphone, Palette, Wallet, Handshake, LogOut } from 'lucide-react';
import { motion } from 'framer-motion';
import { useAuth } from '@/contexts/AuthContext';
import { SupabaseService } from '@/services/SupabaseService';
import { isTeamEmail, TEAM_DOMAIN } from '@/utils/roleAccess';
import { toast } from 'sonner';

// Sólo roles de equipo. Los clientes de Nebu no eligen rol: un admin los invita a su proyecto.
type RoleOption = 'admin' | 'dev' | 'vendedor' | 'marketing' | 'disenadora' | 'finanzas' | 'socio';

const ROLES: {
  id: RoleOption;
  icon: React.ElementType;
  title: string;
  description: string;
}[] = [
  { id: 'admin', icon: Shield, title: 'Admin', description: 'Platform owner and manager' },
  { id: 'socio', icon: Handshake, title: 'Socio', description: 'Partner: projects and analysis' },
  { id: 'vendedor', icon: Briefcase, title: 'Vendedor', description: 'Leads, deals and payments' },
  { id: 'dev', icon: Code2, title: 'Developer', description: 'Building and managing projects' },
  { id: 'marketing', icon: Megaphone, title: 'Marketing', description: 'Content, campaigns and metrics' },
  { id: 'disenadora', icon: Palette, title: 'Diseñadora', description: 'Design ideas and assets' },
  { id: 'finanzas', icon: Wallet, title: 'Finanzas', description: 'Costs, income and payments' },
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
      toast.error('Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="relative h-screen w-screen flex flex-col items-center justify-center bg-[#0D0D0D] overflow-hidden">
      {/* Background */}
      <div className="absolute inset-0 bg-black/40 pointer-events-none" />
      <div className="absolute inset-0 opacity-[0.04] bg-[linear-gradient(rgba(255,255,255,0.4)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.4)_1px,transparent_1px)] bg-[size:60px_60px]" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_80%_at_50%_50%,transparent_40%,rgba(10,10,10,0.85)_100%)] pointer-events-none" />

      <div className="relative z-10 flex flex-col items-center max-w-2xl w-full px-6 text-center">
        {/* Logo */}
        <motion.img
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          src="/logo.png"
          alt="Nebu Studio System"
          className="w-20 sm:w-28 mb-10 opacity-90 drop-shadow-2xl"
        />

        {/* Heading */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2, duration: 0.5 }}
          className="mb-10"
        >
          <h1 className="font-display text-3xl sm:text-4xl tracking-tighter text-white uppercase">
            Welcome to NEBU
          </h1>
          <p className="text-white/50 text-sm mt-2">
            {teamEmail
              ? "What's your role?"
              : `Team roles need a @${TEAM_DOMAIN} email. If you are a client, ask your Nebu contact for an invitation to your project.`}
          </p>
        </motion.div>

        {/* Role cards */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3, duration: 0.5 }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 w-full mb-10"
        >
          {ROLES.map((role) => {
            const Icon = role.icon;
            const isSelected = selected === role.id;
            return (
              <button
                key={role.id}
                onClick={() => setSelected(role.id)}
                disabled={!teamEmail}
                className={`disabled:opacity-30 disabled:pointer-events-none flex flex-col items-center gap-4 p-6 rounded-sm border-2 transition-all duration-200 text-left group hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[3px_3px_0_rgba(214,40,40,0.4)] ${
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

        {/* Continue button */}
        <motion.button
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.5, duration: 0.5 }}
          onClick={handleContinue}
          disabled={!selected || submitting || !teamEmail}
          className="group relative flex items-center justify-center gap-3 px-10 py-3 text-sm font-medium tracking-widest uppercase overflow-hidden border-2 border-[#D62828] bg-transparent transition-all disabled:opacity-30 disabled:cursor-not-allowed enabled:text-[#D62828] enabled:hover:text-white"
        >
          <div className="absolute inset-0 bg-[#D62828] -translate-x-full transition-transform duration-300 ease-out group-enabled:group-hover:translate-x-0" />
          <span className="relative z-10">{submitting ? 'Saving...' : 'Continue'}</span>
        </motion.button>

        {/* Sign out link */}
        <button
          onClick={signOut}
          className="mt-6 flex items-center gap-2 text-xs text-white/30 hover:text-white/60 transition-colors"
        >
          <LogOut size={13} />
          Sign out
        </button>
      </div>

      {/* Bottom accent */}
      <div className="absolute bottom-0 left-0 right-0 h-[4px] bg-[#D62828] shadow-[0_0_16px_rgba(214,40,40,0.5)]" />
    </section>
  );
};

export default RoleSelectionPage;
