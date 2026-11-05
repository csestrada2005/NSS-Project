import { AccountEmailSection } from './AccountEmailSection';
import { FormDestinationSection } from './FormDestinationSection';

/** Ajustes → Correo: los correos de cuenta del sitio (confirmar cuenta, recuperar contraseña) y a dónde llega su formulario. */
export function EmailPanel({ projectId }: { projectId: string | null }) {
  return (
    <>
      <AccountEmailSection projectId={projectId} />
      {projectId && <FormDestinationSection projectId={projectId} />}
    </>
  );
}
