import { Navigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import StaffContacts from './contacts/StaffContacts';
import LoadingSquares from '../components/brand/LoadingSquares';

const ContactsPage = () => {
  const { isCliente, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <LoadingSquares size={40} />
      </div>
    );
  }

  if (isCliente) return <Navigate to="/" replace />; // el cliente no abre /contacts (roleAccess)

  return <StaffContacts />;
};

export default ContactsPage;
