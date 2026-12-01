# Conector de Wyrd para Claude (MCP)

Con este conector, Claude puede ver y trabajar en Wyrd y en el CRM de Nebu **con la cuenta de quien lo conecta**. Claude ve y hace exactamente lo que esa persona puede ver y hacer en la app; ni un dato más.

## Cómo se conecta

1. En Claude: **Ajustes de la organización → Conectores → Agregar → Personalizado → Web**, con la dirección `https://nebustudio.app/mcp`.
2. Cada persona pulsa **Conectar** en Claude. Se abre Wyrd en «Conectar con Claude»; ahí ve los permisos y pulsa **Permitir**.
3. Para subir o bajar archivos (ZIP), en Claude: ajustes de red de la organización → permitir `nebustudio.app`.
4. Para cortar una conexión: **Ajustes → Claude → Revocar**. Ese Claude tendrá que volver a conectar.

Las cuentas **cliente** no pueden conectar. **Vendedor** solo recibe permisos del CRM; **sin rol** (Wyrd) solo de Wyrd; **admin** todos.

## Permisos

| Permiso | Qué deja hacer |
|---|---|
| `wyrd:read` | Ver tus sitios importados, su revisión, sus notas y descargarlos |
| `wyrd:write` | Crear sitios desde un ZIP, reemplazar su diseño, agregar notas y pedir retoques (**gastan créditos**) |
| `crm:read` | Ver leads, tratos, tareas, proyectos, cambios pedidos, briefs y (admin y finanzas) finanzas |
| `crm:write` | Dar de alta y corregir leads, crear tareas y marcar cambios pedidos |

## Herramientas

### Wyrd
| Herramienta | Permiso | Qué hace |
|---|---|---|
| `whoami` | — | Nombre, rol y permisos de quien conectó |
| `wyrd_list_sites` | `wyrd:read` | Tus sitios importados (sin archivados), de 25 en 25 |
| `wyrd_get_site` | `wyrd:read` | Páginas, base de datos, IA, Google, marcas pendientes, vista previa y dirección publicada |
| `wyrd_audit_site` | `wyrd:read` | La misma revisión de «Revisar sitio» |
| `wyrd_get_notes` | `wyrd:read` | NOTAS.md del sitio |
| `wyrd_download_site` | `wyrd:read` | Dirección de un solo uso (10 min) al ZIP del sitio de hoy, con NOTAS.md y CONEXIONES.md |
| `wyrd_upload_zip` | `wyrd:write` | Dirección de un solo uso (30 min, 25 MB) para subir un ZIP con `PUT` y `Content-Type: application/zip`. Una subida pendiente por persona: pedir otra anula la anterior |
| `wyrd_create_site` | `wyrd:write` | Sitio nuevo desde el ZIP subido (mismas reglas que «Subir zip») |
| `wyrd_replace_design` | `wyrd:write` | Paso 1: informe, el sitio no cambia. Paso 2 (`report_id` + `confirm: true`): aplica y deja respaldo |
| `wyrd_add_note` | `wyrd:write` | Una regla bajo «Notas de Wyrd» en NOTAS.md |
| `wyrd_edit_site` | `wyrd:write` | Arranca un retoque (**gasta créditos**) y devuelve un `edit_id`. Uno a la vez por sitio |
| `wyrd_edit_status` | `wyrd:read` | Estado del retoque: pasos, resultado y cuánto tardó |

### CRM
| Herramienta | Permiso | Qué hace |
|---|---|---|
| `crm_today` | `crm:read` | Tus tareas de hoy y vencidas, y las juntas de hoy (hora de México) |
| `crm_search_leads` / `crm_get_lead` | `crm:read` | Buscar contactos y ver uno con sus tratos e historial de etapas |
| `crm_list_deals` / `crm_list_tasks` | `crm:read` | Tratos (por etapa) y tareas (abiertas, vencidas, de una persona) |
| `crm_list_projects` / `crm_get_design_brief` | `crm:read` | Proyectos con su sitio ligado; brief sin dinero y archivos con enlace de 10 min |
| `crm_list_change_requests` | `crm:read` | Cambios pedidos por clientes, con su estado |
| `crm_finance_month` | `crm:read` | Cobrado del mes, pendiente total y mensualidades (solo admin y finanzas) |
| `crm_draft_project_update` | `crm:read` | Junta lo necesario para redactar un aviso al cliente. **No guarda nada**: el aviso se publica en el CRM |
| `crm_create_leads` | `crm:write` | Hasta 200 leads; salta repetidos por correo o teléfono |
| `crm_update_lead` | `crm:write` | Corrige datos o etapa (dueño o admin) |
| `crm_create_task` | `crm:write` | Tarea nueva (el admin asigna a cualquiera; los demás, a sí mismos) |
| `crm_mark_change_request` | `crm:write` | Cambio pedido: nuevo, en curso o hecho (equipo del proyecto). El cliente ve el estado |

## Lo que nunca hace

Publicar sitios, borrar, restaurar versiones, cobros, pagos, roles, chat de grupos, «Prueba el flujo» ni cambios directos a tablas o filas de un sitio. Nunca devuelve datos bancarios ni pagos al equipo.

## Cómo funciona por dentro (para el equipo)

- Código: `server/routes/mcp.js` (servidor MCP, OAuth y la pantalla de aprobación), `server/mcpAuth.js` (fichas y sesión), `server/mcpCrm.js` (CRM), `server/mcpWyrdWrite.js` (escritura de Wyrd).
- **Identidad:** al aprobar, el servidor abre una sesión de Supabase de la persona (cifrada). Todo se lee y escribe con esa sesión, así que aplican las reglas de la base; la escritura de Wyrd llama a las mismas rutas `/api` que usa el estudio. Única excepción: las juntas (`crm_meetings`), que se leen con la regla de `/api/crm/meetings`.
- **Bitácora:** `mcp_audit_log` guarda herramienta, resultado y el **tamaño** de cada dato enviado, nunca su contenido.
- **Topes:** 60 llamadas por minuto por persona; respuestas de hasta 20 KB (las más largas se recortan y lo dicen).
- **Bandera:** `MCP_ENABLED=1` en Render. Apagada, todo el conector da 404 y «Conectar con Claude» dice «El conector de Claude no está disponible».
- **Migraciones:** `20240168000000_mcp_connector.sql` (conector) y `20240169000000_crm_change_request_status.sql` (estado de los cambios pedidos).
- Subidas, descargas y retoques en curso viven en memoria: si Render reinicia, se pierden (un retoque ya guardado queda).
