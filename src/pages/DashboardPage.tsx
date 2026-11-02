import { useAuth } from "@/contexts/AuthContext";
import AdminDashboard from "@/pages/dashboard/AdminDashboard";
import DevDashboard from "@/pages/dashboard/DevDashboard";
import SellerDashboard from "@/pages/dashboard/SellerDashboard";
import ClientDashboard from "@/pages/dashboard/ClientDashboard";
import NebuLoader, { NEBU_LOADER_FULL } from '../components/brand/NebuLoader';

const DashboardPage = () => {
  const { loading, isAdmin, isDev, isVendedor, isCliente } = useAuth();

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <NebuLoader size={NEBU_LOADER_FULL} />
      </div>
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
