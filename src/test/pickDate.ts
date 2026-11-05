import { fireEvent } from '@testing-library/react';

/** Abre el calendario con estilo (DatePicker), va al mes de la fecha ('AAAA-MM-DD') y la elige. */
export function pickDate(trigger: HTMLElement, iso: string) {
  if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger);
  const want = iso.slice(0, 7);
  for (let i = 0; i < 48; i++) {
    const dialog = document.querySelector('[role="dialog"][data-month]');
    if (!dialog) throw new Error('El calendario no se abrió');
    const have = dialog.getAttribute('data-month') as string;
    if (have === want) break;
    fireEvent.click(dialog.querySelector(`[aria-label="${have < want ? 'Mes siguiente' : 'Mes anterior'}"]`) as Element);
  }
  const day = document.querySelector(`[data-date="${iso}"]`);
  if (!day) throw new Error(`No hay un día ${iso} en el calendario`);
  fireEvent.click(day);
}
