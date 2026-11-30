import { AccountEmailSection } from './AccountEmailSection';
import { FormDestinationSection } from './FormDestinationSection';
import { BuyerMailSection } from './BuyerMailSection';
import { WhatsappSection } from './WhatsappSection';

/** Ajustes → Correo: los correos de cuenta del sitio (confirmar cuenta, recuperar contraseña) y a dónde llega su formulario. */
export function EmailPanel({ projectId }: { projectId: string | null }) {
  return (
    <>
      <AccountEmailSection projectId={projectId} />
      {projectId && <FormDestinationSection projectId={projectId} />}
      {projectId && <WhatsappSection projectId={projectId} />}
      {projectId && <BuyerMailSection projectId={projectId} />}
    </>
  );
}
