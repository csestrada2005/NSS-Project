import { AccountEmailSection } from './AccountEmailSection';

/** Ajustes → Correo: los correos de cuenta del sitio (confirmar cuenta, recuperar contraseña). */
export function EmailPanel({ projectId }: { projectId: string | null }) {
  return <AccountEmailSection projectId={projectId} />;
}
