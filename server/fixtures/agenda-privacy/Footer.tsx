
import { SiteFact } from '@/components/SiteFact';

export function Footer() {
  return (
    <footer className="border-t border-hsl(var(--brand-fg)/0.1) bg-[hsl(var(--brand-bg))] py-10">
      <div className="max-w-5xl mx-auto px-6 flex flex-col gap-6">

        {/* Brand */}
        <div className="flex flex-col gap-1">
          <span className="font-display font-semibold text-[hsl(var(--brand-fg))] text-sm tracking-[0.12em] uppercase">
            <SiteFact field="name" />
          </span>
          <span className="text-xs text-[hsl(var(--brand-muted))]">
            <SiteFact field="tagline" />
          </span>
        </div>

        {/* Copyright + Privacy */}
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs text-[hsl(var(--brand-muted))]">
          <p>© {new Date().getFullYear()} Testing By Nebu. Todos los derechos reservados.</p>
          <a
            href="#privacidad"
            className="text-[hsl(var(--brand-fg))] no-underline hover:underline underline-offset-2 transition-colors"
          >
            Aviso de privacidad
          </a>
        </div>

        {/* Photo credits */}
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs leading-normal text-[hsl(var(--brand-muted))]">
          <span>
            Fotos vía{' '}
            <a
              href="https://unsplash.com/?utm_source=wyrd_forge&utm_medium=referral"
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-2 hover:text-[hsl(var(--brand-fg))] transition-colors"
            >
              Unsplash
            </a>
            :
          </span>
          <a href="https://unsplash.com/@silverkblack?utm_source=wyrd_forge&utm_medium=referral" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[hsl(var(--brand-fg))] transition-colors">Vitaly Gariev</a>
          <a href="https://unsplash.com/@hahn_david_com?utm_source=wyrd_forge&utm_medium=referral" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[hsl(var(--brand-fg))] transition-colors">David Hahn</a>
          <a href="https://unsplash.com/@vagaro?utm_source=wyrd_forge&utm_medium=referral" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[hsl(var(--brand-fg))] transition-colors">Vagaro</a>
          <a href="https://unsplash.com/@linkedinsalesnavigator?utm_source=wyrd_forge&utm_medium=referral" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[hsl(var(--brand-fg))] transition-colors">LinkedIn Sales Solutions</a>
          <a href="https://unsplash.com/@hcdigital?utm_source=wyrd_forge&utm_medium=referral" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[hsl(var(--brand-fg))] transition-colors">Hc Digital</a>
          <a href="https://unsplash.com/@dawidtkocz?utm_source=wyrd_forge&utm_medium=referral" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[hsl(var(--brand-fg))] transition-colors">Dawid Tkocz</a>
          <a href="https://unsplash.com/@teddygraphics?utm_source=wyrd_forge&utm_medium=referral" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[hsl(var(--brand-fg))] transition-colors">Piotr Wilk</a>
          <a href="https://unsplash.com/@chamavito?utm_source=wyrd_forge&utm_medium=referral" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[hsl(var(--brand-fg))] transition-colors">Victor Carvalho</a>
          <a href="https://unsplash.com/@thestandingdesk?utm_source=wyrd_forge&utm_medium=referral" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[hsl(var(--brand-fg))] transition-colors">TheStandingDesk</a>
          <a href="https://unsplash.com/@internethillary?utm_source=wyrd_forge&utm_medium=referral" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[hsl(var(--brand-fg))] transition-colors">Hillary Black</a>
        </div>

      </div>
    </footer>
  );
}

export default Footer;
                          