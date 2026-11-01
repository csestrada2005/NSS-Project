import { Outlet } from 'react-router-dom';
import { Footer } from './Footer';
import { StickyCta } from '@/kits/funcion/StickyCta';

export function Layout() {
  return (
    <div className="flex flex-col min-h-screen">
      <main className="flex-grow w-full">
        <Outlet />
      </main>
      <Footer />
      <StickyCta href="#contacto">Cuéntanos qué necesitas</StickyCta>
    </div>
  );
}

export default Layout;