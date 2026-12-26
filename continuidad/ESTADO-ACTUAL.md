# Estado Actual — Migración TARS POS a Runtime v27

## Último punto de control

- **Fecha y hora:** 2026-12-26 00:49 UTC
- **Rama actual:** `migration/runtime-v27`
- **Commit base de referencia:** `283bdcf9914311bec10e9c418b7b72d0bbae5756` (P0-7; base auditada `38d27d2a3daeb8df44836683862bd431e8f819df`)
- **Fase actual:** P0 — Bloqueantes de operación, dinero, consistencia y privacidad (**cerrada en local/simulado; pendiente revisión y validación real**)
- **Tarea actual:** `P0-8` (`GAP 23`) — Cumplimiento de `redactPersonalData` en `intelligence.runtimeDecide()`
- **Estado:** `terminado` (pruebas simuladas locales; `P0-7` y `P0-9` quedan `pendiente de validación real`)

## Archivos modificados en este punto de control

- `server/commercial/intelligence.js`
- `server/qa/runtime-v27-p0-test.js`
- `server/ACTUALIZACION-TARS-RUNTIME.md`
- `continuidad/DECISIONES.md`, `continuidad/ESTADO-ACTUAL.md`, `continuidad/PLAN-MIGRACION.md`, `continuidad/RESULTADOS-QA.md`, `continuidad/PENDIENTES.md`

## Verificaciones y correcciones realizadas

- Se confirmó que `P0-8` **no** estaba publicado en GitHub (`origin/migration/runtime-v27` estaba en `283bdcf`, P0-7). Se reconstruyó exclusivamente `P0-8` sin repetir `P0-1` a `P0-7`.
- En `server/commercial/intelligence.js` se agregó `createRuntimeRedactor()` (local por llamada, sin persistencia ni caché) y se integró en `runtimeDecide()` cuando `config()?.redactPersonalData === true`:
  - Redacta `message.text`, `history[].text`, `state.draft.observations`, `state.pending.question` y `results[].{say,info,error,userSay}` (incluyendo `result` anidado).
  - Elimina `name`, `recipientName`, `phone`, `recipientPhone` y `address` de `state.draft` antes de enviar al modelo, y recuerda sus valores para enmascararlos si aparecen en el historial o en resultados.
  - Mantiene redactado el payload en el reintento por JSON inválido (`invalidAutonomousPlan`).
  - Restaura marcadores `[nombre_N]`, `[telefono_N]`, `[direccion_N]`, `[correo_N]`, `[id_N]`, `[dato_N]` localmente en `plan.args` antes de devolver el plan para preservar `grounded` en `save_info`.
  - Requiere al menos un dígito en la regex de identificadores de pedido/cita para evitar falsos positivos (p. ej. `"pedido agrega"`).
  - Cuando `redactPersonalData !== true`, el comportamiento no cambia.
- Se actualizó la nota de `redactPersonalData` en `server/ACTUALIZACION-TARS-RUNTIME.md`.
- Se añadieron 3 pruebas permanentes de regresión en `server/qa/runtime-v27-p0-test.js`, comprobando fallo antes del fix (`13 pass / 3 fail`) y éxito después (`16 pass / 0 fail`).

## Pruebas aprobadas y fallidas (última ejecución)

- **Aprobadas (simuladas/estáticas locales):** `67 / 67` en `node --test qa/runtime-v27-p0-test.js qa/tars-runtime-bridge-test.js qa/tars-sin-flujo-anterior-test.js qa/mixed-payment-test.js qa/tars-brain-test.js` (`duration_ms: 10573.696093`).
  - `qa/runtime-v27-p0-test.js`: `16 / 16` (incluye 15 simuladas + 1 chequeo estático de `TARSApp.swift`).
  - `qa/tars-runtime-bridge-test.js`: `26 / 26` (modelo simulado).
  - `qa/tars-sin-flujo-anterior-test.js`: `5 / 5` (con puntos ciegos documentados en `AUDITORIA.md`).
  - `qa/mixed-payment-test.js`: `3 / 3`.
  - `qa/tars-brain-test.js`: `17 / 17`.
- **Fallidas:** `0`.
- **Pendientes de validación real:** Cloudflare Workers AI (`@cf/google/gemma-4-26b-a4b-it`) real (incluyendo si el modelo copia correctamente `[nombre_N]`/`[telefono_N]`/`[direccion_N]` con `redactPersonalData: true`), WhatsApp Baileys real, impresora USB física, compilación Xcode e iOS/Android físicos; `qa/websocket-test.js` y `qa/commercial-test.js` #4 (`ws` ausente en este entorno).

## Comandos ejecutados

- `node --test qa/runtime-v27-p0-test.js` (antes del fix: `13 pass, 3 fail`)
- `node --test qa/runtime-v27-p0-test.js qa/tars-runtime-bridge-test.js qa/tars-sin-flujo-anterior-test.js qa/mixed-payment-test.js qa/tars-brain-test.js` (después del fix: `67 pass, 0 fail`)

## Problemas pendientes

- Queda pendiente **`P0-9` (validación real)** y la revisión humana del cierre de **P0** antes de iniciar **P1**.

## Próxima acción exacta

**Detenerse aquí para revisión del cierre de P0.** No iniciar P1 hasta que el usuario revise el informe final de P0 y apruebe avanzar. Validar en entorno real (`P0-9`): Cloudflare Workers AI (con y sin `redactPersonalData: true`), WhatsApp Baileys, impresora USB física, compilación Xcode y dispositivos Android/iOS reales.

## Resumen de avance P0

| ID | Hallazgo | Estado |
| --- | --- | --- |
| P0-1 | GAP 1: `transferInfo()` en `need_proof` (`transfer`/`mixed`, borrador, `payChange` y rechazo) | terminado (mock) |
| P0-2 | GAP 3b / GAP 19: `cash → transfer/mixed` (`stage='verify_transfer'`, `!pospago` mixto, reenvío sin handoff) | terminado (mock) |
| P0-3 | GAP 7: Inbox huérfano tras `claim` + `draftQuote` | terminado (mock) |
| P0-4 | GAP 6 / GAP 20: Sincronía RT↔POS de domicilio compartido y exclusión de `settleShared` | terminado (mock) |
| P0-5 | GAP 15: Arranque de `sweep()`, `start()`, `repairLegacy()` en `pump()` + `db.next` atómico | terminado (mock) |
| P0-6 | GAP 8: Sincronía `!poshumano`/`!posretomar`/`changeHuman`/`finishHuman` ↔ `staffTakeover`/`staffRelease` | terminado (mock) |
| P0-7 | GAP 17 / Paridad iOS: UI `verify_transfer`/`proof` y `quote` en `OrderDetail` + `DEC-007` | pendiente de validación real (Xcode/iOS) |
| P0-8 | GAP 23: Cumplimiento de `redactPersonalData` en `intelligence.runtimeDecide()` (`DEC-008`) | terminado (mock) |
| P0-9 | Validación real (Cloudflare AI, Baileys, USB, Android/iOS físicos, Xcode) | pendiente de validación real |
