# CRM.md — Nebu Studio (el sistema de Admin)

Fuente de verdad de la IDEA del CRM, dictada por Samuel (2026-11-02). La cola de trabajo sigue en `QUEUE.md`; aquí está el mapa completo y qué parte ya existe.
Wyrd Forge y el CRM siguen separados.

## Cómo leer este archivo
| Marca | Significa |
|---|---|
| ✅ | Ya existe y funciona (en `main`) |
| 🟡 | Existe a medias o con otra forma; se dice qué falta |
| ⬜ | No existe todavía |
| 💤 | Existe, pero NO está en esta lista: se queda como «(will be soon)» (visible pero apagado/etiquetado) y no se toca |

> Estado según rutas y archivos del repo al 2026-11-02; las marcas 🟡 se confirman leyendo el código al abrir cada bloque.

## La idea en una frase
**Conectar vendedores con desarrolladores y admin. Todo conectado, simple, con instrucciones claras, toda la información centralizada.**
Regla de producto: la ÚNICA comunicación por WhatsApp es con clientes; el equipo habla dentro del software.

---

## 0. Cimientos (ya hechos)
- ✅ Entrada con correo `@nebustudio.com` OBLIGATORIO para roles de equipo (bloque 1).
- ✅ Roles: admin, dev, vendedor, marketing, diseñadora, finanzas, socio, cliente; el cliente sólo lee lo suyo; pagos del vendedor sólo los suyos (migración `20240115000000`, aplicada por Samuel).
- ✅ **Equipo** (`/team`, sólo admin; 2c-1): quién está, última conexión, números de cada vendedor y su meta del mes.
- ✅ **Reasignar** (2c-2): el admin ve el dueño de cada lead y el vendedor de cada deal, y los pasa a otro vendedor/admin (también asigna un lead del Pool); avisa a los dos. Reglas en `server/reassign.js`. Límite: no queda historial del cambio (haría falta migración) y los pagos ya creados no se mueven.
- ✅ **Roles** (`/roles`, sólo admin; 2c-1): otorgar o cambiar el rol de equipo, incluidos admin y socio (advertencia roja y confirmación). Reglas en `server/roleGrant.js`: nadie cambia su propio rol, sólo correos @nebustudio.com, los clientes no se tocan aquí.
- ✅ Invitar cliente: endpoint `POST /api/admin/clients/invite` + botón «Invitar cliente» en `/team` (elige proyecto sin cliente). Necesita `CRM_RESEND_API_KEY` en Render y `nebustudio.com` verificado en Resend.
- ✅ **Quitar acceso** (en `/roles`): deja a la persona sin rol; sus leads/deals se reasignan aparte.
- ✅ Pantallas de login / rol / pendiente con scroll, español por defecto, búho de carga.
- ✅ Tema claro/oscuro (compartido con Wyrd), calcado de la landing.
- ✅ **Encuesta al primer ingreso** (bloque 4a): nombre y edad, OBLIGATORIA para todo el equipo (el cliente no); bloquea el CRM hasta completarla; si la base falla deja pasar. CV descartado (decisión de Samuel: el emparejamiento debe ser casi automático).
- ✅ **Cuestionario de trabajo** (vendedores y desarrolladores): 8 preguntas, 4 ejes (comunicación, ritmo, estructura, energía). Datos y puntaje en `src/utils/personality.ts`.

## 1. Transversal (afecta a todos los paneles)
| Idea | Estado | Nota |
|---|---|---|
| **Grupos** con chat interno (red social del equipo); un proyecto cerrado se avisa solo a finanzas, admin y los que correspondan | ✅ | `/groups` (bloque 3): chat en tiempo real, texto y enlaces; al ganar un deal se crea el grupo (vendedor + admins + finanzas) y el admin agrega al desarrollador; grupo «General» del equipo; no leídos en el menú. Archivos: con el panel del cliente |
| **Grupos por afinidad:** el cuestionario de personalidad empareja vendedor↔desarrollador y crea el grupo | ✅ | Bloque 4b: al ganar un deal, el admin ve en el grupo la sugerencia (afinidad por parecido, máx. 3 proyectos por dev) y lo agrega con un clic. El admin ve el perfil de cada persona en `/team` |
| **Oficina virtual:** quién trabaja, en qué, horas medidas | ✅ | `/office`: «Ahora» y «Horas» (tiempo activo); todo el equipo ve quién está y dónde, las horas sólo la persona y el admin; 90 días de detalle y luego totales por día |
| **Transcripts de videollamadas:** cada panel puede subirlos (cliente, entre devs…) | ✅ | Texto y/o archivo por proyecto en Grupos, Mis proyectos y panel del cliente; el cliente ve los suyos y los que el equipo comparte |
| **Lista de pendientes de todos** (se ve en Admin): admin manda tareas, los demás anotan las suyas | ✅ | `/tasks` (2c-3): título, detalle, fecha límite, estado; pestaña «Todos» y asignar a cualquiera sólo admin; salen en «Para hoy» del vendedor |
| **Calificación:** admin califica a los roles | ❌ | Descartada por Samuel (2026-11-02) |
| **Instrucciones MUY claras por rol** (las escribe el admin) | ⏸ | Se harán con VIDEOS por rol (Samuel, 2026-11-02); se quitó la pantalla de texto |
| **Aprobaciones del admin** (muchas) | 🟡 | Hoy: aprobar rol de usuario (`UserApprovalPanel`). Falta: aprobar cierres, tareas, etc. |
| **Agente analista** (dónde bajar costos, mejorar, errores, que no se escape nada) | ✅ | `/analyst`, sólo admin: reglas fijas + lectura de la IA, botón «Analizar ahora» (máx 5 al día), historial y «Atendido». Nunca modifica datos |
| **Alertas inteligentes** (seguimiento, cobrar mensualidad, cuello de botella…) | ⬜ | Hay notificaciones básicas |
| **Admin ve proyectos por desarrollador y por vendedor, en «carpetas»** | ⬜ | |

## 2. Panel Ventas (rol vendedor)
| Idea | Estado | Nota |
|---|---|---|
| Dashboard por vendedor | ✅ | `SellerDashboard` (2b-3): 4 números, meta del mes, «Para hoy», barras de 6 meses, mensualidades por cobrar |
| Alertas inteligentes | 🟡 | «Para hoy» en el dashboard: deadlines ≤7 días o vencidos, leads Nuevo sin tocar >3 días, tareas. Faltan: cobrar mensualidad, cuello de botella, avisos por correo |
| Gráficas (cuánto cerraste, cuánto ganaste) | 🟡 | Barras de lo cerrado por mes en su dashboard; falta «cuánto has ganado» (comisión) |
| **Leads compartidos:** directorio con toda la info; click = el lead pasa a ser tuyo y sale de la lista | ✅ | Pantalla `/leads` (Pool, Mis leads, Agregar); bloque 2b-1 |
| **Deals** (CRM básico): estatus, mensualidad, precio, deadlines | ✅ | `/deals` nuevo (2b-2): 4 etapas, mensualidad, deadline, historial; nace de un lead «Interesado». «Enviar al cliente»/revisiones siguen en `/deals/legacy` hasta el bloque del cliente |
| **Pagos:** cobrar fijos y mensualidades | ✅ | Stripe en pesos (modo prueba primero): el admin/finanzas crean el cobro en Finanzas > Proyectos y el cliente paga con «Pagar» en `/finance`. Mensualidad mes a mes (no suscripción); el Analista avisa si falta generarla |
| **Panel «videojuego» por vendedor:** instrucciones, ventas, cuánto se le paga, estatus, metas | ⬜ | |

**Regla de pago al vendedor (Samuel, 2026-11-02):** 10% de la mensualidad POR MES. Los proyectos son de 3 meses MÍNIMO (plan de noviembre);
con ~$25,000 al mes el vendedor se lleva ~$2,500/mes y un mínimo de ~$7,500 por proyecto (las cifras varían). El mes 4 en adelante se maneja aparte (otra propuesta).
Pendiente: mostrarlo en el panel «videojuego» (se calcula desde `deals.monthly_amount` y `closed_at`).
**Meta del mes:** la fija el admin en `revenue_targets` (pantalla en el 2c; mientras, por SQL).

## 3. Panel Marketing + Diseñadora
| Idea | Estado |
|---|---|
| Los 2 de marketing suben carrusel propuesto, plan, ideas, lo ya subido, métricas | ✅ `/content` (7a): imágenes + enlaces; métricas en texto libre |
| Diseñadora ve todo y sube ideas; marketing las ve | ✅ `/content` (7a): la diseñadora sólo crea «Idea» |


## 4. Panel Admin
| Idea | Estado |
|---|---|
| Análisis de todo (proyectos, finanzas, alertas de todos y de todo) | ⬜ (🟡 `AdminDashboard` básico) |
| Proyectos de los socios (Sebas, Sam, Josep) + análisis generales | ⬜ |
| Meta del mes por vendedor | ✅ en `/team` |
| Tareas: por socio, pagos pendientes, etc. | 🟡 `/tasks` (2c-3) para todo el equipo; falta «pagos pendientes» y tareas por socio como vista propia |
| Admin general desarrollador: ve TODOS los proyectos | 🟡 `/projects` ya lo da al admin |

## 5. Panel Desarrolladores
| Idea | Estado |
|---|---|
| Cómo usar Wyrd: reglas, todo explícito | ⬜ |
| Qué tiene que hacer cada desarrollador | ⬜ |
| Datos y archivos por proyecto | 🟡 `ProjectHubPage` (`/projects/:id/hub`) |
| Conexión desarrollador↔vendedor (con Josep y Samuel como admin); **sólo el desarrollador modifica el proyecto de Wyrd**; updates entre ellos y hacia el cliente | ⬜ |

## 6. Panel Finanzas
| Idea | Estado |
|---|---|
| Dashboard de gastos, costos y ganancia. **El Sheets ya no existe: las finanzas se manejan desde cero dentro del CRM** (decisión de Samuel, 2026-11-02) | ✅ `/finanzas`: F1 el mes (costos fijos/variables, cobrado, ganancia, por cobrar, mensualidades) y F2 pestaña «Proyectos» (créditos de Forge en pesos, gastos extra, comisión estimada, margen, aviso, tipo de cambio) |

(Hoy finanzas sólo entra a inicio, notificaciones y ajustes.)

## 7. Panel Clientes
| Idea | Estado |
|---|---|
| Pagos | ✅ `ClientFinance` |
| Updates visuales del proyecto | ✅ `/portal` lee los updates del dev (bloque 5) |
| Análisis | ⬜ |
| Mensualidad | ⬜ |
| Subir archivos (PDF, imágenes, links…) | ✅ `/portal` (bloque 6a): bucket privado, 10 MB; el equipo los ve en `/my-projects` |
| Pedir un cambio (documento o mensaje) | ✅ mensaje (6a); avisa a admin, vendedor y dev. Documento: con los archivos |
| Ver el desarrollo del proyecto | ✅ foto fija que publica el dev con «Publicar para el cliente»; el cliente navega pero no edita |

## 8. 💤 «Will be soon» — existen, NO están en la lista
Se quedan etiquetadas «(will be soon)» y no se desarrollan hasta nuevo aviso. **Hecho:** en el menú `Métricas` y `AI Studio` salen atenuadas con la etiqueta «Pronto» (siguen abriendo). `/proposals` es del flujo del cliente.
- `/metrics` completo (Performance, Forecast, Meta Ads, Web Analytics, AI Reports)
- `/ai-studio`
- `/proposals`
- Cualquier otra pantalla del menú que no esté arriba.

Pendiente de decidir cómo se ven: etiqueta en el menú / gris sin entrar / escondidas del vendedor (hoy el vendedor ya no entra a métricas ni AI Studio).

---

## Regla: las pantallas viejas se REHACEN, no se parchan (decidido 2026-11-02)
Proyectos, pipeline (deals), pagos, contactos, dashboards y métricas se construyeron ANTES de este rediseño. Cada una se vuelve a hacer dentro de su panel nuevo
(proyectos → Admin/Dev, deals y contactos → Ventas, pagos → Ventas/Finanzas/Cliente). Mientras tanto la vieja sigue funcionando tal cual, sin arreglos nuevos.
Lo que SÍ se conserva porque ya funciona en el servidor: el cobro del anticipo de un deal con Stripe (`server.js`, `deals.stripe_checkout_session_id`, `deposit_*`) y las revisiones de deal (`deal_revisions`).

## Orden propuesto (a confirmar con Samuel; un bloque por sesión)
Criterio: lo que más conecta primero, porque todo lo demás cuelga de ahí.
1. **2a Base de datos del núcleo:** leads con dueño, grupos, tareas, mensajes, encuesta (tablas + seguridad por rol, probado en Postgres real).
2. **2b Ventas:** leads compartidos con «tomar», deal completo, dashboard del vendedor.
3. **2c Admin:** pendientes y tareas, carpetas por dev/vendedor, aprobaciones, reasignar.
4. **3 Grupos y chat** (cierre de venta avisa a finanzas/admin/dev; vendedor↔dev).
5. **4 Encuesta + personalidad + emparejamiento.**
6. **5 Desarrolladores** (instrucciones, vínculo con vendedor, updates al cliente).
7. **6 Cliente** (updates, archivos, pedir cambio): ✅ 6a. El cobro con Stripe (6b) pasa al FINAL del CRM.
8. **7 Marketing/Diseño, Finanzas, oficina virtual, transcripts, calificación, agente analista.**

## Decisiones abiertas
- ¿Qué ve el vendedor de los leads/deals de otros? (propuesta: leads compartidos, deals sólo los suyos).
- Marcar lo «will be soon»: ¿etiqueta, gris, o escondido?
- Cuestionario de personalidad: ¿lo diseñas tú o proponemos uno corto?
- Cobro: Stripe (llaves `sk_…`, webhook propio `whsec_…`, ver conversación) y quién cobra mensualidades.
