import { useEffect } from 'react';
import { Suspense } from 'react';
import PageLoading from '@/components/brand/PageLoading';
import { Outlet, Navigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { ThemeProvider } from '@/contexts/ThemeContext';
import NebuLoader, { NEBU_LOADER_FULL } from '../components/brand/NebuLoader';
import { useForgeLang } from '@/i18n/forge/useForgeLang';

export function StudioLayout() {
  const { user, loading } = useAuth();

  // Nombre de la pestaña por zona: Wyrd Forge aquí, Nebu Studio en WorkspaceLayout.
  useEffect(() => {
    document.title = 'Wyrd Forge';
  }, []);

  // `lang` del documento = idioma elegido en Wyrd (lectores de pantalla,
  // corrector del navegador, traducción automática).
  const { lang } = useForgeLang();
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  if (loading) {
    return (
      <ThemeProvider>
        <div className="wyrd-root h-screen w-screen flex items-center justify-center bg-background">
          <NebuLoader size={NEBU_LOADER_FULL} />
        </div>
      </ThemeProvider>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <ThemeProvider>
      <div className="wyrd-root h-screen w-screen overflow-hidden">
        <Suspense fallback={<PageLoading />}><Outlet /></Suspense>
      </div>
    </ThemeProvider>
  );
}
