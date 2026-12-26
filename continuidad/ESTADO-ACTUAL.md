# Estado Actual — Migración TARS POS a Runtime v27

## Último punto de control

- **Fecha y hora:** 2026-12-26 00:01 UTC
- **Rama actual:** `migration/runtime-v27`
- **Commit base de referencia:** `bbccbe0aa3c0a77e9ee0d02e4a7a222cb4100b8c` (P0-4; base auditada `38d27d2a3daeb8df44836683862bd431e8f819df`)
- **Fase actual:** P0 — Bloqueantes de operación, dinero, consistencia y privacidad
- **Tarea actual:** `P0-5` (`GAP 15`) — Inicialización de `ensureRuntime()`/`start()`/`repairLegacy()`/`sweep()` en `pump()` sin pedidos registrados y `newOrderId` / `register` atómicos y sin colisiones
- **Estado:** `terminado` (en pruebas simuladas locales; pendiente de validación real en `P0-9`)

## Archivos modificados en este punto de control

- `server/commercial/tars-runtime-bridge.js`
- `server/qa/runtime-v27-p0-test.js`
- `continuidad/ESTADO-ACTUAL.md`, `continuidad/PLAN-MIGRACION.md`, `continuidad/RESULTADOS-QA.md`, `continuidad/PENDIENTES.md`

## Verificaciones y correcciones realizadas

- Se añadieron 2 pruebas permanentes en `server/qa/runtime-v27-p0-test.js`; ambas fallaron antes del fix (`draft.reminded === undefined` tras reinicio con 0 pedidos, y `Persistencia no confirmada` / `Consecutivo inválido` en `recovery-store.js:19` cuando `orders.json` quedaba atrás respecto a `runtime-state.json`).
- En `tars-runtime-bridge.js:pump()`, ahora se inicializa el runtime si hay pedidos `runtime`, estado abierto en `runtime-state.json` o `engineOn()`, se llama `start()`, se ejecuta `repairLegacy()` una vez y se ejecuta `runtime.sweep()` cuando el negocio está habilitado y abierto.
- En `tars-runtime-bridge.js:store.newOrderId()`, se calcula el consecutivo usando el máximo entre `orders.json` y `runtime-state.json` y se persiste `api.save()` inmediatamente.
- En `tars-runtime-bridge.js:register()`, se asegura `api.db.next > Number(ro.id)` antes de llamar `api.register()` para no disparar `Consecutivo inválido` en recuperación.

## Pruebas aprobadas y fallidas (última ejecución)

- **Aprobadas (simuladas/locales):** `42 / 42` (`qa/runtime-v27-p0-test.js`: 11/11, `qa/tars-runtime-bridge-test.js`: 26/26, `qa/tars-sin-flujo-anterior-test.js`: 5/5).
- **Fallidas:** `0`.
- **No ejecutadas / pendientes de entorno o validación real:** `qa/websocket-test.js`, `qa/commercial-test.js` #4 (`ws` ausente); validación real (Cloudflare Workers AI, Baileys, USB, Android/iOS reales, Xcode).

## Comandos ejecutados

- `node --test qa/runtime-v27-p0-test.js` (antes del fix: `9 pass, 2 fail`)
- `node --test qa/runtime-v27-p0-test.js qa/tars-runtime-bridge-test.js qa/tars-sin-flujo-anterior-test.js` (después del fix: `42 / 42 pass`)

## Problemas pendientes

- Quedan abiertos `P0-6` a `P0-9`.

## Próxima acción exacta

Iniciar **`P0-6` (`GAP 8` — sincronización bidireccional `!poshumano` / `!posretomar` / `changeHuman` / `finishHuman` ↔ `runtime.staffTakeover` / `runtime.staffRelease`)**:
1. Revisar `commercial.js:1017-1025,1128-1134,1704` y `tars-runtime-bridge.js:200-245`.
2. Añadir pruebas en `server/qa/runtime-v27-p0-test.js` reproduciendo `!poshumano` (que debe marcar `ch.mode='human'` de inmediato en `runtime-state.json` y evitar recordatorios `sweep()`) y `!posretomar` / `finishHuman` (que debe volver a `ch.mode='bot'` de inmediato).
3. Verificar fallo, implementar sincronía, ejecutar pruebas, actualizar `continuidad/`, commit y push a `migration/runtime-v27`.

## Resumen de avance P0

| ID | Hallazgo | Estado |
| --- | --- | --- |
| P0-1 | GAP 1: `transferInfo()` en `need_proof` (`transfer`/`mixed`, borrador, `payChange` y rechazo) | terminado (mock) |
| P0-2 | GAP 3b / GAP 19: `cash → transfer/mixed` (`stage='verify_transfer'`, `!pospago` mixto, reenvío sin handoff) | terminado (mock) |
| P0-3 | GAP 7: Inbox huérfano tras `claim` + `draftQuote` | terminado (mock) |
| P0-4 | GAP 6 / GAP 20: Sincronía RT↔POS de domicilio compartido y exclusión de `settleShared` | terminado (mock) |
| P0-5 | GAP 15: Arranque de `sweep()`, `start()`, `repairLegacy()` en `pump()` + `db.next` atómico | terminado (mock) |
| P0-6 | GAP 8: Sincronía `!poshumano`/`!posretomar`/`changeHuman`/`finishHuman` ↔ `staffTakeover`/`staffRelease` | pendiente |
| P0-7 | GAP 17 / Paridad iOS: UI `verify_transfer`/`proof` y `quote` en `OrderDetail` + visibilidad Inbox | pendiente |
| P0-8 | GAP 23: Cumplimiento de `redactPersonalData` en `intelligence.runtimeDecide()` | pendiente |
| P0-9 | Validación real (Cloudflare AI, Baileys, USB, Android/iOS físicos, Xcode) | pendiente de validación real |
