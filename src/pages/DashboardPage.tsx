import PageLoading from '@/components/brand/PageLoading';
import { useAuth } from "@/contexts/AuthContext";
import AdminDashboard from "@/pages/dashboard/AdminDashboard";
import DevDashboard from "@/pages/dashboard/DevDashboard";
import SellerDashboard from "@/pages/dashboard/SellerDashboard";
import ClientDashboard from "@/pages/dashboard/ClientDashboard";

const DashboardPage = () => {
  const { loading, isAdmin, isDev, isVendedor, isCliente } = useAuth();

  if (loading) {
    return (
      <PageLoading />
    );
  }

  if (isAdmin) {
    return <AdminDashboard />;
  }
  if (isVendedor) return <SellerDashboard />;
  if (isDev) return <DevDashboard />;
  if (isCliente) return <ClientDashboard />;

  // Fallback for any unrecognised role
  return <DevDashboard />;
};

export default DashboardPage;
