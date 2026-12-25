# Estado Actual — Migración TARS POS a Runtime v27

## Último punto de control

- **Fecha y hora:** 2026-12-25 23:59 UTC
- **Rama actual:** `migration/runtime-v27`
- **Commit base de referencia:** `6de56f16b29026564d845a1cff4328cb9a6b3315` (P0-2; base auditada `38d27d2a3daeb8df44836683862bd431e8f819df`)
- **Fase actual:** P0 — Bloqueantes de operación, dinero, consistencia y privacidad
- **Tarea actual:** `P0-3` (`GAP 7`) — Limpieza y archivo de `humanChats` al descartar stub de cotización (`dropStub` / `staffQuote`)
- **Estado:** `terminado` (en pruebas simuladas locales; pendiente de validación real en `P0-9`)

## Archivos modificados en este punto de control

- `server/commercial/tars-runtime-bridge.js`
- `server/qa/runtime-v27-p0-test.js`
- `continuidad/ESTADO-ACTUAL.md`, `continuidad/PLAN-MIGRACION.md`, `continuidad/RESULTADOS-QA.md`, `continuidad/PENDIENTES.md`

## Verificaciones y correcciones realizadas

- Se añadió prueba permanente en `server/qa/runtime-v27-p0-test.js` reproduciendo `claim` + `draftQuote`; falló antes del fix confirmando `humanChats` huérfano.
- En `tars-runtime-bridge.js:dropStub()`, ahora se archivan y eliminan las entradas de `db.humanChats` que apunten al `stub.id` eliminado y se llama `runtime.staffRelease(o.rtQuoteChat)` limpiando `ch.posHuman=false`.

## Pruebas aprobadas y fallidas (última ejecución)

- **Aprobadas (simuladas/locales):** `38 / 38` (`qa/runtime-v27-p0-test.js`: 7/7, `qa/tars-runtime-bridge-test.js`: 26/26, `qa/tars-sin-flujo-anterior-test.js`: 5/5).
- **Fallidas:** `0`.
- **No ejecutadas / pendientes de entorno o validación real:** `qa/websocket-test.js`, `qa/commercial-test.js` #4 (`ws` ausente); validación real (Cloudflare Workers AI, Baileys, USB, Android/iOS reales, Xcode).

## Comandos ejecutados

- `node --test qa/runtime-v27-p0-test.js` (antes del fix: `6 pass, 1 fail`)
- `node --test qa/runtime-v27-p0-test.js qa/tars-runtime-bridge-test.js qa/tars-sin-flujo-anterior-test.js` (después del fix: `38 / 38 pass`)

## Problemas pendientes

- Quedan abiertos `P0-4` a `P0-9`.

## Próxima acción exacta

Iniciar **`P0-4` (`GAP 6` / `GAP 20` — sincronía RT↔POS de domicilio compartido y exclusión de `settleShared`)**:
1. Revisar `tars-runtime-bridge.js:100-154` (`pump`, `syncOrders`, `runtimeToPos`) y `commercial.js:365-392` (`settleShared`).
2. Añadir pruebas en `server/qa/runtime-v27-p0-test.js` reproduciendo `GAP 6` (despacho de ancla en efectivo) y `GAP 20` (`settleShared` mutando pedido `runtime` por transferencia).
3. Verificar fallos antes del fix, implementar sincronía RT→POS en `pump()` y excluir `o.engine==='runtime'` en `settleShared()`, ejecutar pruebas, actualizar `continuidad/`, commit y push a `migration/runtime-v27`.

## Resumen de avance P0

| ID | Hallazgo | Estado |
| --- | --- | --- |
| P0-1 | GAP 1: `transferInfo()` en `need_proof` (`transfer`/`mixed`, borrador, `payChange` y rechazo) | terminado (mock) |
| P0-2 | GAP 3b / GAP 19: `cash → transfer/mixed` (`stage='verify_transfer'`, `!pospago` mixto, reenvío sin handoff) | terminado (mock) |
| P0-3 | GAP 7: Inbox huérfano tras `claim` + `draftQuote` | terminado (mock) |
| P0-4 | GAP 6 / GAP 20: Sincronía RT↔POS de domicilio compartido y exclusión de `settleShared` | pendiente |
| P0-5 | GAP 15: Arranque de `sweep()`, `start()`, `repairLegacy()` al iniciar / `pump()` + atomicidad `db.next` | pendiente |
| P0-6 | GAP 8: Sincronía `!poshumano`/`!posretomar`/`changeHuman`/`finishHuman` ↔ `staffTakeover`/`staffRelease` | pendiente |
| P0-7 | GAP 17 / Paridad iOS: UI `verify_transfer`/`proof` y `quote` en `OrderDetail` + visibilidad Inbox | pendiente |
| P0-8 | GAP 23: Cumplimiento de `redactPersonalData` en `intelligence.runtimeDecide()` | pendiente |
| P0-9 | Validación real (Cloudflare AI, Baileys, USB, Android/iOS físicos, Xcode) | pendiente de validación real |
