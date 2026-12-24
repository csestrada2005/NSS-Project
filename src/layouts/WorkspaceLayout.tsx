import { useEffect, useState } from 'react';
import { setCacheOwner } from '@/utils/dataCache';
import { Suspense } from 'react';
import PageLoading from '@/components/brand/PageLoading';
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
  // Cambiar este número vuelve a montar la pantalla abierta: pide todo de nuevo y, como lo guardado se ve al instante, sin puntitos.
  const [refreshKey, setRefreshKey] = useState(0);
  const { user, loading, profile, pendingApproval } = useAuth();
  const location = useLocation();

  // Nombre de la pestaña por zona: Nebu Studio aquí, Wyrd Forge en StudioLayout.
  useEffect(() => {
    document.title = 'Nebu Studio';
  }, []);

  // Sesión sin perfil todavía (base lenta o sin copia guardada): AuthContext reintenta ~15 s. Mientras, búho de carga; sólo después «Cuenta en configuración».
  const waitingProfile = !!user && !profile;
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (!waitingProfile) { setGaveUp(false); return; }
    const id = setTimeout(() => setGaveUp(true), 16000);
    return () => clearTimeout(id);
  }, [waitingProfile]);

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
    setCacheOwner(null);   // sin sesión no queda nada guardado
    return <Navigate to="/login" replace />;
  }
  setCacheOwner(user.id); // si es otra persona, se borra lo de la anterior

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

    if (!gaveUp) {
      return (
        <ThemeProvider>
          <div className="nebu-crm h-screen flex items-center justify-center bg-background">
            <NebuLoader size={NEBU_LOADER_FULL} />
          </div>
        </ThemeProvider>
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
            <Topbar onToggleSidebar={() => setSidebarOpen((p) => !p)} onRefresh={() => setRefreshKey((k) => k + 1)} />
            {/* CP2: en el panel del cliente nada que se lea va en 12 px; el equipo no cambia. */}
            <main className={`nebu-crm-main flex-1 overflow-y-auto p-6 md:p-8 pb-20 lg:pb-8${profile?.role === 'cliente' ? ' [&_.text-xs]:text-sm' : ''}`}>
              <div className="animate-fade-in">
                <Suspense fallback={<PageLoading />}><Outlet key={refreshKey} /></Suspense>
              </div>
            </main>
          </div>
        </div>
        </SurveyGate>
      </ThemeProvider>
    </LanguageProvider>
  );
}
