import { useAuth } from "@/contexts/AuthContext";
import ResumenPage from "@/pages/resumen/ResumenPage";
import ClientPortalPage from "@/pages/client/ClientPortalPage";
import PageLoading from '../components/brand/PageLoading';

/** Inicio por rol: el equipo ve «Resumen» y el cliente cae directo al tablero bento de su negocio (UI2, 2A). */
const DashboardPage = () => {
  const { loading, isCliente } = useAuth();
  if (loading) return <PageLoading />;
  return isCliente ? <ClientPortalPage /> : <ResumenPage />;
};

export default DashboardPage;
