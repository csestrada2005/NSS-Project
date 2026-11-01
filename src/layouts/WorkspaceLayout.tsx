import { useEffect, useState } from 'react';
import { Outlet, Navigate, useLocation } from 'react-router-dom';
import { canAccess } from '@/utils/roleAccess';
import { LanguageProvider } from '@/contexts/LanguageContext';
import { ThemeProvider } from '@/contexts/ThemeContext';
import SurveyGate from '@/components/onboarding/SurveyGate';
import { useAuth } from '@/contexts/AuthContext';
import AppSidebar from '@/components/AppSidebar';
import { Topbar } from '@/components/Topbar';
import SetupPage from '@/pages/SetupPage';
import RoleSelectionPage from '@/pages/RoleSelectionPage';
import PendingApprovalPage from '@/pages/PendingApprovalPage';
import NebuLoader, { NEBU_LOADER_FULL } from '../components/brand/NebuLoader';

export function WorkspaceLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { user, loading, profile, pendingApproval } = useAuth();
  const location = useLocation();

  // Nombre de la pestaña por zona: Nebu Studio aquí, Wyrd Forge en StudioLayout.
  useEffect(() => {
    document.title = 'Nebu Studio';
  }, []);

  if (loading) {
    return (
      <ThemeProvider>
        <div className="nebu-crm h-screen flex items-center justify-center bg-background">
          <NebuLoader size={NEBU_LOADER_FULL} />
        </div>
      </ThemeProvider>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!profile?.role) {
    if (pendingApproval) {
      return (
        <LanguageProvider>
          <PendingApprovalPage />
        </LanguageProvider>
      );
    }

    if (profile && !profile.pending_role) {
      return (
        <LanguageProvider>
          <RoleSelectionPage />
        </LanguageProvider>
      );
    }

    return (
      <LanguageProvider>
        <SetupPage />
      </LanguageProvider>
    );
  }

  if (!canAccess(profile.role, location.pathname)) return <Navigate to="/" replace />;

  return (
    <LanguageProvider>
      <ThemeProvider>
        <SurveyGate>
        <div className="nebu-crm h-screen flex overflow-hidden bg-background">
          <AppSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
          <div className="flex-1 flex flex-col overflow-hidden">
            <Topbar onToggleSidebar={() => setSidebarOpen((p) => !p)} />
            <main className="nebu-crm-main flex-1 overflow-y-auto p-6 md:p-8 pb-20 lg:pb-8">
              <div className="animate-fade-in">
                <Outlet />
              </div>
            </main>
          </div>
        </div>
        </SurveyGate>
      </ThemeProvider>
    </LanguageProvider>
  );
}
