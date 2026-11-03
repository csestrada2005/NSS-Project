import { Navigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { canUseForge } from '@/utils/roleAccess';
import NebuLoader, { NEBU_LOADER_FULL } from '../brand/NebuLoader';

export const ProtectedRoute = ({ children, forge }: { children: React.ReactNode; forge?: boolean }) => {
  const { user, loading, profile } = useAuth();

  // Keep the spinner until auth+profile are both resolved.
  // The arbitrary 1200ms canRedirect delay has been removed — it was masking
  // the real issue (loading becoming false too early) and caused black screens
  // in new tabs where loading finished before canRedirect fired.
  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen w-screen bg-background">
        <NebuLoader size={NEBU_LOADER_FULL} />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  // Forge es de admin y dev: vendedor, cliente y demás vuelven al inicio aunque escriban la URL.
  if (forge && !canUseForge(profile?.role)) return <Navigate to="/" replace />;

  return <>{children}</>;
};
