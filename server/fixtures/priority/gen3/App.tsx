// Este archivo lo escribe Wyrd (no la IA) a partir de las páginas del proyecto.
import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Layout from './components/layout/Layout';
import Index from './pages/Index';
import NotFound from './pages/NotFound';
import { AuthProvider } from './modules/accounts/AuthContext';
import { RequireRole } from './modules/accounts/RequireRole';

const LoginPage = lazy(() => import('./modules/accounts/LoginPage'));
const ResetPassword = lazy(() => import('./modules/accounts/ResetPassword'));

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Suspense fallback={<div className="min-h-[40vh]" />}>
        <Routes>
          <Route path="/" element={<Layout />}>
            <Route index element={<Index />} />
            <Route path="login" element={<LoginPage />} />
            <Route path="reset-password" element={<ResetPassword />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
