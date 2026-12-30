import { useState } from 'react';
import { AccountEmailSection } from './AccountEmailSection';
import { FormDestinationSection } from './FormDestinationSection';
import { BuyerMailSection } from './BuyerMailSection';
import { WhatsappSection } from './WhatsappSection';
import { useForgeLang } from '@/i18n/forge/useForgeLang';

type MailSubTab = 'contact' | 'buyer' | 'account';

/** Ajustes → Correo: organizado en 3 sub-pestañas limpias (Contacto, Correos al cliente y Correos de cuenta). */
export function EmailPanel({ projectId }: { projectId: string | null }) {
  const { lang } = useForgeLang();
  const [sub, setSub] = useState<MailSubTab>('contact');

  if (!projectId) return <AccountEmailSection projectId={projectId} />;

  const tabs: { id: MailSubTab; label: string }[] = [
    { id: 'contact', label: lang === 'es' ? 'Contacto' : 'Contact' },
    { id: 'buyer', label: lang === 'es' ? 'Correos al cliente' : 'Customer emails' },
    { id: 'account', label: lang === 'es' ? 'Correos de cuenta' : 'Account emails' },
  ];

  return (
    <div className="space-y-5">
      <div className="flex gap-1 border-b border-border overflow-x-auto pb-px">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSub(tab.id)}
            className={`px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors border-b-2 -mb-px ${
              sub === tab.id ? 'border-primary text-foreground font-semibold' : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {sub === 'contact' && (
        <div className="space-y-5">
          <FormDestinationSection projectId={projectId} />
          <WhatsappSection projectId={projectId} />
        </div>
      )}
      {sub === 'buyer' && <BuyerMailSection projectId={projectId} />}
      {sub === 'account' && <AccountEmailSection projectId={projectId} />}
    </div>
  );
}
