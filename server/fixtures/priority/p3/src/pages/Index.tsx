
import { SEO } from '@/components/SEO';
import { HeroSection } from '@/components/sections/HeroSection';
import { LineRevealDivider } from '@/components/sections/LineRevealDivider';
import { AreasSection } from '@/components/sections/AreasSection';
import { AcompañamientoSection } from '@/components/sections/AcompañamientoSection';
import { ContactSection } from '@/components/sections/ContactSection';
import { AseguradorasSection } from '@/components/sections/AseguradorasSection';
import { StickyCta } from '@/kits/funcion/StickyCta';

export function Index() {
  return (
    <>
      <SEO
        title="Priority — Bienestar para tu futuro"
        description="Acompañamiento en seguros y protección patrimonial: salud, ahorro, auto, vida y hogar."
      />
      <HeroSection />
      <LineRevealDivider />
      <AreasSection />
      <LineRevealDivider />
      <AcompañamientoSection />
      <ContactSection />
      <AseguradorasSection />
      <StickyCta href="#contacto">Cuéntanos qué necesitas</StickyCta>
    </>
  );
}

export default Index;
                  