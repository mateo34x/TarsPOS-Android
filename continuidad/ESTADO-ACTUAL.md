# Estado Actual — Migración TARS POS a Runtime v27

## Último punto de control

- **Fecha y hora:** 2026-12-26 00:02 UTC
- **Rama actual:** `migration/runtime-v27`
- **Commit base de referencia:** `ba4eafbd0c110cad44a99f670354150d2c9379f5` (P0-5; base auditada `38d27d2a3daeb8df44836683862bd431e8f819df`)
- **Fase actual:** P0 — Bloqueantes de operación, dinero, consistencia y privacidad
- **Tarea actual:** `P0-6` (`GAP 8`) — Sincronía bidireccional inmediata `changeHuman` / `finishHuman` (`!poshumano`, `!posretomar`, `close`) ↔ `runtime.staffTakeover` / `runtime.staffRelease`
- **Estado:** `terminado` (en pruebas simuladas locales; pendiente de validación real en `P0-9`)

## Archivos modificados en este punto de control

- `server/commercial/tars-runtime-bridge.js`
- `server/commercial/commercial.js`
- `server/qa/runtime-v27-p0-test.js`
- `continuidad/ESTADO-ACTUAL.md`, `continuidad/PLAN-MIGRACION.md`, `continuidad/RESULTADOS-QA.md`, `continuidad/PENDIENTES.md`

## Verificaciones y correcciones realizadas

- Se añadió prueba permanente en `server/qa/runtime-v27-p0-test.js` reproduciendo `!poshumano` + `tick()` + `!posretomar`; falló antes del fix (`mode` seguía `'bot'`).
- Se expuso `setHuman(chat, active)` en `tars-runtime-bridge.js` (conservando `humanBy` cuando ya está en `'human'`, actualizando `posHuman` y guardando `runtime-state.json`).
- Se invocó `getRuntimeBridge().setHuman(...)` desde `changeHuman()` y `finishHuman()` en `commercial.js` cuando `RUNTIME_ON() && !test`.

## Pruebas aprobadas y fallidas (última ejecución)

- **Aprobadas (simuladas/locales):** `43 / 43` (`qa/runtime-v27-p0-test.js`: 12/12, `qa/tars-runtime-bridge-test.js`: 26/26, `qa/tars-sin-flujo-anterior-test.js`: 5/5).
- **Fallidas:** `0`.
- **No ejecutadas / pendientes de entorno o validación real:** `qa/websocket-test.js`, `qa/commercial-test.js` #4 (`ws` ausente); validación real (Cloudflare Workers AI, Baileys, USB, Android/iOS reales, Xcode).

## Comandos ejecutados

- `node --test qa/runtime-v27-p0-test.js` (antes del fix: `11 pass, 1 fail`)
- `node --test qa/runtime-v27-p0-test.js qa/tars-runtime-bridge-test.js qa/tars-sin-flujo-anterior-test.js` (después del fix: `43 / 43 pass`)

## Problemas pendientes

- Quedan abiertos `P0-7` (iOS `verify_transfer`/`proof` + `quote` + visibilidad Inbox), `P0-8` (`redactPersonalData`) y `P0-9` (validación real).

## Próxima acción exacta

Iniciar **`P0-7` (`GAP 17` — Paridad iOS para `verify_transfer`/`proof` y `quote` en `OrderDetail` + decisión de visibilidad en Inbox)**:
1. Inspeccionar `ios/Sources/TARSApp.swift` (especialmente alrededor de línea 308 y 409-413) y `app/src/main/java/com/tars/pos/MainActivity.java` (línea 346) para paridad de acciones y payload API.
2. Inspeccionar `commercial.js:899-919` (`inboxList`) y `server/commercial/app-api.js` para verificar cómo se exponen pedidos `verify_transfer` y `quote`.
3. Implementar botones `Aprobar pago` / `Rechazar comprobante` y `Cotizar domicilio` en iOS `OrderDetail`, documentar honestamente que Xcode/compilación iOS no está disponible en Linux (`pendiente de validación real`), commit y push a `migration/runtime-v27`.

## Resumen de avance P0

| ID | Hallazgo | Estado |
| --- | --- | --- |
| P0-1 | GAP 1: `transferInfo()` en `need_proof` (`transfer`/`mixed`, borrador, `payChange` y rechazo) | terminado (mock) |
| P0-2 | GAP 3b / GAP 19: `cash → transfer/mixed` (`stage='verify_transfer'`, `!pospago` mixto, reenvío sin handoff) | terminado (mock) |
| P0-3 | GAP 7: Inbox huérfano tras `claim` + `draftQuote` | terminado (mock) |
| P0-4 | GAP 6 / GAP 20: Sincronía RT↔POS de domicilio compartido y exclusión de `settleShared` | terminado (mock) |
| P0-5 | GAP 15: Arranque de `sweep()`, `start()`, `repairLegacy()` en `pump()` + `db.next` atómico | terminado (mock) |
| P0-6 | GAP 8: Sincronía `!poshumano`/`!posretomar`/`changeHuman`/`finishHuman` ↔ `staffTakeover`/`staffRelease` | terminado (mock) |
| P0-7 | GAP 17 / Paridad iOS: UI `verify_transfer`/`proof` y `quote` en `OrderDetail` + visibilidad Inbox | pendiente |
| P0-8 | GAP 23: Cumplimiento de `redactPersonalData` en `intelligence.runtimeDecide()` | pendiente |
| P0-9 | Validación real (Cloudflare AI, Baileys, USB, Android/iOS físicos, Xcode) | pendiente de validación real |
