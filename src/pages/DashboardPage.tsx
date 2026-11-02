import { useAuth } from "@/contexts/AuthContext";
import ResumenPage from "@/pages/resumen/ResumenPage";
import ClientDashboard from "@/pages/dashboard/ClientDashboard";
import PageLoading from '../components/brand/PageLoading';

/** «Resumen» (antes Dashboard): una pantalla para todos los roles; el cliente conserva su vista de proyecto y pagos. */
const DashboardPage = () => {
  const { loading, isCliente } = useAuth();
  if (loading) return <PageLoading />;
  return isCliente ? <ClientDashboard /> : <ResumenPage />;
};

export default DashboardPage;
