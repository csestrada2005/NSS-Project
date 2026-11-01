/** El texto de la ficha del cliente en DESIGN.md (sin el título), o '' si no hay. */
export function clientSheetText(designMd: string | undefined | null): string;
/** false si la ficha rechaza las fotos de stock; true si no dice nada o no hay ficha. */
export function sheetAllowsStock(designMd: string | undefined | null): boolean;
export function sheetChrome(designMd: string | undefined | null): { present: boolean; noHeader: boolean; noFooter: boolean };
export function exactTexts(designMd: string | undefined | null): string[];
export function sheetFacts(designMd: string | undefined | null): string[];
export function sheetHasDataForm(designMd: string | undefined | null): boolean;
export function layoutWithoutHeader(src: string): string;
export function chromePathsSkipped(designMd: string | undefined | null): string[];
export function exactTextsNote(designMd: string | undefined | null): string;
