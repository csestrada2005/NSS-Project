import { Navigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import StaffFinance from './finance/StaffFinance';
import ClientFinance from './finance/ClientFinance';
import TeamPayouts from './finance/TeamPayouts';
import LoadingSquares from '../components/brand/LoadingSquares';

const FinancePage = () => {
  const { isCliente, isAdmin, isDev, isVendedor, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex items-center justify-center py-32">
        <LoadingSquares size={40} />
      </div>
    );
  }

  if (isAdmin) return <Navigate to="/finanzas" replace />; // Pagos ya vive dentro de Finanzas

  if (isCliente) {
    return <ClientFinance />;
  }

  if (isDev || isVendedor) return <TeamPayouts manage={false} canRequest={isDev} />; // cada quien ve sólo lo que se le paga a él

  return <StaffFinance />;
};

export default FinancePage;
