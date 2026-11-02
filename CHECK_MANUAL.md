# Check manual conjunto — Nebu Studio (CRM) + Wyrd

Cómo usarlo: ve en orden. En cada paso anota **OK / FALLÓ / RARO** y, si no es OK, una frase de lo que viste (sin pegar consolas completas). Si algo sale inesperado: PARAMOS y me lo traes, no se arregla en caliente.
Haz el check con la pestaña recargada (Ctrl+F5) después del último deploy. Tiempo estimado: 1 h 15 min a 2 h.

## 0. Antes de empezar (10 min)
- [ ] 0.1 Render muestra el deploy más reciente como «Live» y `/api/health` responde con el mismo commit que `git log -1`.
- [ ] 0.2 Migraciones: confirma que corriste `20240131_crm_charges` en el Supabase principal (si no, el paso 9 fallará).
- [ ] 0.3 En Render existen `CRM_STRIPE_SECRET_KEY`, `CRM_STRIPE_WEBHOOK_SECRET` y `APP_URL` = `https://estrada-cuatre-project.onrender.com` (sin diagonal al final). Llaves de **prueba**.
- [ ] 0.4 Cuentas a la mano: admin, dev, vendedor, marketing, diseñadora, finanzas, un cliente invitado y un correo que NO sea @nebustudio.com. Dos navegadores (o uno normal y uno incógnito).

## 1. Entrada: login, roles, aprobación (10 min) — navegador incógnito
- [ ] 1.1 `/login` en claro: búho NEGRO grande, título «NEBU STUDIO» en letra gruesa, etiqueta roja «SYSTEM», botón rojo «Entrar con Google» con sombra dura.
- [ ] 1.2 Interruptor arriba a la derecha → oscuro: búho ROJO, texto blanco. Recarga: se recuerda.
- [ ] 1.3 Entra con una cuenta nueva @nebustudio.com sin rol: aparece el selector con 5 roles. «Continuar» apagado hasta elegir; al elegir, la opción se «hunde» con ✓.
- [ ] 1.4 Elige un rol y Continuar → pantalla «Aprobación pendiente» con «Solicitado: …».
- [ ] 1.5 Entra con un correo que no es @nebustudio.com: ves la explicación y NO ves roles.
- [ ] 1.6 En el teléfono (o ventana angosta): nada se sale de la pantalla.
- [ ] 1.7 «Cerrar sesión» funciona en roles y en pendiente.

## 2. Admin: estructura general (10 min)
- [ ] 2.1 Menú lateral: NO existe «View as», NO existe «Métricas». Aparece «Resumen», «Forge» (no «AI Studio»); ya NO hay «Aprobaciones».
- [ ] 2.2 El rojo del menú (opción activa, números) es el mismo rojo de los botones, en claro y en oscuro.
- [ ] 2.3 Barra de arriba: en español dice «NEBU Analista» en `/analyst`; en inglés (botón EN) «NEBU Analyst». Revisa 5 pantallas más en los dos idiomas.
- [ ] 2.4 Cambiar de pestaña: carga con 3 puntitos grandes y centrados (no el búho de línea).
- [ ] 2.5 Notificaciones también carga con 3 puntitos.
- [ ] 2.6 Colapsa y expande el menú: se ve bien.

## 3. Solicitudes de rol, en Roles (5 min)
- [ ] 3.1 No existe «Aprobaciones» en el menú. En «Roles» arriba aparece «Solicitudes pendientes (n)» con la solicitud del paso 1.4, con el rol que pidió YA puesto en el selector y «Confirmar» al lado.
- [ ] 3.2 Confirmar → la persona entra con ese rol al recargar. El número del menú en «Roles» baja.
- [ ] 3.3 «Rechazar» en otra solicitud → desaparece y la persona ve el selector otra vez.
- [ ] 3.4 Cambiar el selector a otro rol y confirmar da ESE rol.
- [ ] 3.5 Eliminar a una persona de prueba: si entra con la sesión abierta, NO se queda en «Cuenta en configuración»: en unos segundos vuelve al login. Al entrar de nuevo ve el selector de roles.
- [ ] 3.6 Con un rol que no es admin, `/roles` por URL directa NO abre.

## 4. Resumen (antes Dashboard) (10 min)
- [ ] 4.1 Menú y barra de arriba dicen «Resumen» (inglés: «Summary»). En la Oficina virtual, «Inicio» también aparece como «Resumen».
- [ ] 4.2 Admin: tarjetas de Leads, Pipeline, Proyectos, Pagos, Finanzas, Créditos, Roles, Analista, Forge, Tareas, Oficina, Contenido y Notificaciones. Cada una carga con sus puntitos y muestra cifras.
- [ ] 4.3 Cada botón «Ver todo» abre la pantalla completa correcta.
- [ ] 4.4 Compara 3 cifras con la pantalla completa (por ejemplo Roles, Finanzas «Por cobrar» y Tareas pendientes). Anota cualquiera que no coincida.
- [ ] 4.5 Dev ve solo: Forge, Mis proyectos, Tareas, Oficina, Notificaciones. Vendedor ve «Mi mes», Leads, Pipeline, Proyectos, Pagos, Tareas, Oficina, Notificaciones. Marketing, Diseñadora y Finanzas ven solo lo suyo.
- [ ] 4.6 Cliente conserva su vista de proyecto y pagos.

## 4b. Memoria de pantallas y botón «Actualizar» (10 min)
- [ ] 4b.1 Abre Leads (la primera vez tarda, con puntitos). Ve a Resumen y regresa a Leads: aparece AL INSTANTE, sin puntitos.
- [ ] 4b.2 Repite con Pipeline, Proyectos, Pagos, Tareas, Contactos y Notificaciones: al volver se ven al instante.
- [ ] 4b.3 Arriba a la derecha hay un botón «Actualizar» (en inglés «Refresh»). Al apretarlo gira un momento y la pantalla se vuelve a pedir SIN recargar toda la página y sin puntitos.
- [ ] 4b.4 En dos navegadores: toma un lead en uno y en el otro apreta «Actualizar»: el cambio aparece.
- [ ] 4b.5 Cierra sesión y entra con OTRA cuenta: no se ve nada de lo de la anterior (ni un instante).
- [ ] 4b.6 F5 (recargar la página) vuelve a empezar de cero: es lo esperado.
- [ ] 4b.7 Anota cualquier pantalla donde seguiste viendo puntitos al volver.

## 5. Ventas: Leads, Pipeline (Deals), Contactos, Propuestas (15 min)
- [ ] 5.1 Leads: lista, crear, editar, filtrar. Botones y campos con el estilo nuevo.
- [ ] 5.2 Pipeline: mover un deal de etapa; abrir uno.
- [ ] 5.3 Propuestas: crear y ver una.
- [ ] 5.4 Entra como vendedor: solo ve lo suyo (sin Equipo, Roles, Créditos, Analista, Finanzas).

## 6. Proyectos, Mis proyectos, Pagos (15 min)
- [ ] 6.1 Proyectos: lista y detalle. Textos en español (el texto de «sin proyectos» y «Abrir Wyrd Forge» ya deben salir en español, y el botón con estilo).
- [ ] 6.2 Pagos → «Agregar Pago»: abre la ventana; revisa sus listas desplegables (estilo) y el botón Guardar.
- [ ] 6.3 Como dev: «Mis proyectos» muestra solo los suyos.
- [ ] 6.4 «Publicar para el cliente» en el menú del estudio: muestra el aviso de versión de prueba.

## 7. Panel del cliente (10 min) — cuenta cliente
- [ ] 7.1 «Mi proyecto» abre el portal; ve el desarrollo en modo solo-lectura (no edita).
- [ ] 7.2 Solo ve lo que el dev publicó con «Publicar para el cliente».
- [ ] 7.3 No ve Equipo, Roles, Leads, Tareas, Aprobaciones.

## 8. Equipo: Tareas, Grupos, Oficina virtual, Equipo, Roles (15 min)
- [ ] 8.1 Tareas: crear, completar. Grupos: mandar un mensaje (llega a otro usuario).
- [ ] 8.2 Oficina virtual: aparecen quién está y dónde; tras unos minutos suben las horas.
- [ ] 8.3 Equipo y Roles (admin): lista de personas y cambio de rol.
- [ ] 8.4 Marketing/Diseñadora: solo ven «Contenido» (crear, EDITAR, borrar un contenido).

## 9. Dinero: Finanzas, Créditos, Cobros con Stripe (25 min)
- [ ] 9.1 Finanzas (admin y finanzas): costos mensuales fijos y variables, costos por proyecto, ganancias, rentabilidad por proyecto.
- [ ] 9.2 Créditos (admin): pestaña por proyecto, asignar créditos. Un proyecto sin créditos NO genera (mensaje claro).
- [ ] 9.3 Cobro desde Finanzas: crea un cobro (mensualidad o pago único, en pesos).
- [ ] 9.4 Como cliente: botón «Pagar» → Stripe de prueba con la tarjeta 4242 4242 4242 4242 → vuelve al sitio.
- [ ] 9.5 El cobro queda «Pagado» y el pago correspondiente se actualiza. Pagar dos veces no duplica.
- [ ] 9.6 Un pago rechazado (tarjeta de prueba de fallo) queda como fallido, sin romper nada.

## 10. Analista (admin) (5 min)
- [ ] 10.1 `/analyst`: «Correr» genera un reporte; el sexto intento del día dice que ya no hay corridas (máx. 5).
- [ ] 10.2 Marcar «Atendido» funciona; el historial se conserva.

## 11. Transcripts y archivos (5 min)
- [ ] 11.1 Subir una transcripción a un proyecto y verla; el cliente NO ve archivos privados.

## 12. Forge / Wyrd (25 min)
- [ ] 12.1 «Forge» en el menú abre directo el panel de Wyrd (ya no hay página intermedia ni Novy). `/ai-studio` redirige a `/forge`.
- [ ] 12.2 Crear un proyecto con un prompt corto; el búho 3D en claro (negro) y en oscuro (armadura roja).
- [ ] 12.3 Botones, ventanas y chat de Wyrd con el estilo nuevo (borde grueso, sombra dura; oscuro: negro/rojo con texto blanco).
- [ ] 12.4 Compara el archivo `index-*.js` de la generación contra el de Publicar (misma versión).
- [ ] 12.5 Publicar y abrir el sitio resultante.

## 13. Tema y estilo en todo el sitio (15 min)
- [ ] 13.1 Recorre 8 pantallas en CLARO y 8 en OSCURO: botones, campos, tarjetas, listas desplegables, ventanas.
- [ ] 13.2 «Guardar» y «Borrar» se distinguen en oscuro (sabemos que se parecen; dime si molesta).
- [ ] 13.3 Anota todo botón que se vea «viejo» (sin borde grueso/sombra) y en qué pantalla está.
- [ ] 13.4 Anota todo texto en inglés estando en español.

## Al terminar
Pásame tu lista (OK/FALLÓ/RARO por número). Yo comparo contra los mundos pre-registrados, y si algo falla paramos y decides tú el arreglo.
