// Ayudas de las pruebas del editor por herramientas (B5). No es una prueba: `node --test "server/*.test.js"` no la corre.
let n = 0;
/** Una llamada a herramienta del modelo falso. */
export const call = (name, input) => ({ type: 'tool_use', id: `tu${++n}`, name, input });
export const rep = (path, old, nw) => call('replace_in_file', { path, old, new: nw });
export const view = (path, from_line, to_line) => call('view_file', { path, from_line, to_line });
export const fin = (summary = 'Listo.') => call('finish', { summary });
export const cannot = (message) => call('cannot', { message });
/** Texto suelto del modelo (debe descartarse). */
export const say = (text) => ({ type: 'text', text });
/** Un turno: lista de bloques. */
export const turn = (...blocks) => blocks;
/** Todo el contenido del último mensaje de usuario del modelo falso, como texto (los resultados de herramientas). */
export const lastResults = (req) => JSON.stringify(req.messages.at(-1).content);
