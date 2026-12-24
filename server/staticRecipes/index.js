// WN5 (2026-11-30): recetas del editor. El modelo solo ve la lista (RECIPES_TEXT); el texto completo llega con la herramienta recipe { name }.
import storeCartOrders from './store-cart-orders.js';
import whatsappOrder from './whatsapp-order.js';
import booking from './booking.js';
import loyaltyStamps from './loyalty-stamps.js';
import accountsArea from './accounts-area.js';
import contactForm from './contact-form.js';
import metaPixel from './meta-pixel.js';
import wyrdShop from './wyrd-shop.js';

export const RECIPE_MAX_BYTES = 6 * 1024;
export const RECIPES = new Map([storeCartOrders, wyrdShop, whatsappOrder, booking, loyaltyStamps, accountsArea, contactForm, metaPixel].map((r) => [r.name, r]));

const ALWAYS = `ALWAYS: follow the project notes (NOTAS.md) over this recipe if they disagree, and never change the site's design (colors, fonts, buttons, spacing): reuse its markup and classes. Adapt names of things the visitor sees to the site's language; table and column names stay exactly as written.`;

/** Texto completo de una receta, o null si no existe. */
export function recipeText(name) {
  const r = RECIPES.get(name);
  return r ? `${r.text}\n\n${ALWAYS}` : null;
}

export const RECIPES_TEXT = `RECIPES. Tested step-by-step guides for common requests. When the request matches one, call recipe { name } BEFORE changing anything and follow it (one recipe per need; never for small edits like colors or texts):
${[...RECIPES.values()].map((r) => `- ${r.name}: ${r.line}`).join('\n')}`;
