import { fireEvent } from '@testing-library/react';

/** Ayudantes para las listas desplegables con estilo (Select/WyrdSelect), que ya no son un <select> nativo. */
const open = (trigger: HTMLElement) => { if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger); };

/** Abre la lista y elige la opción con ese valor. */
export function pick(trigger: HTMLElement, value: string) {
  open(trigger);
  const li = document.querySelector(`[role="option"][data-value="${value}"]`);
  if (!li) throw new Error(`No hay una opción con valor «${value}»`);
  fireEvent.click(li);
}

/** Abre la lista y devuelve los textos de sus opciones. */
export function optionLabels(trigger: HTMLElement): string[] {
  open(trigger);
  return Array.from(document.querySelectorAll('[role="option"]')).map((o) => o.textContent ?? '');
}
