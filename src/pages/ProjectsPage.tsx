import { Navigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import AdminProjects from './projects/AdminProjects';
import LoadingSquares from '../components/brand/LoadingSquares';

// Solo el admin abre /projects (roleAccess la niega a los demás roles); la red de seguridad manda a los demás al inicio.
const ProjectsPage = () => {
  const { loading, isAdmin } = useAuth();

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <LoadingSquares size={40} />
      </div>
    );
  }

  return isAdmin ? <AdminProjects /> : <Navigate to="/" replace />;
};

export default ProjectsPage;
