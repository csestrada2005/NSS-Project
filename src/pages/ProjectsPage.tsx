import { useAuth } from '@/contexts/AuthContext';
import StaffProjects from './projects/StaffProjects';
import ClientProjects from './projects/ClientProjects';
import AdminProjects from './projects/AdminProjects';
import LoadingSquares from '../components/brand/LoadingSquares';

const ProjectsPage = () => {
  const { loading, isCliente, isAdmin } = useAuth();

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <LoadingSquares size={40} />
      </div>
    );
  }

  if (isCliente) {
    return <ClientProjects />;
  }

  if (isAdmin) {
    return <AdminProjects />;
  }

  return <StaffProjects />;
};

export default ProjectsPage;
