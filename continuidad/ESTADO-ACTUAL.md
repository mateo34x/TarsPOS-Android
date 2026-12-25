# Estado Actual — Migración TARS POS a Runtime v27

## Último punto de control

- **Fecha y hora:** 2026-12-25 23:56 UTC
- **Rama actual:** `migration/runtime-v27`
- **Commit base de referencia:** `f1d04522b886891d333f27f1db74969da34ac9ae` (punto de control anterior; base auditada `38d27d2a3daeb8df44836683862bd431e8f819df`)
- **Fase actual:** P0 — Bloqueantes de operación, dinero, consistencia y privacidad
- **Tarea actual:** `P0-1` (`GAP 1`) — Datos bancarios (`transferInfo`) en `need_proof` (borrador nuevo transferencia/mixto, `payChange` y rechazo de comprobante)
- **Estado:** `terminado` (en pruebas simuladas locales; pendiente de validación real en `P0-9`)

## Archivos modificados en este punto de control

- `server/commercial/rt-domain-pos.js`
- `server/commercial/tars-runtime-bridge.js`
- `server/commercial/commercial.js`
- `server/qa/runtime-v27-p0-test.js` (nuevo)
- `continuidad/ESTADO-ACTUAL.md`, `continuidad/RESULTADOS-QA.md`, `continuidad/PENDIENTES.md`

## Verificaciones y correcciones realizadas

- Se creó `server/qa/runtime-v27-p0-test.js` con 3 pruebas permanentes para `GAP 1`; las 3 fallaron antes del fix reproduciendo exactamente la ausencia de `transferInfo`.
- Se añadió parámetro dinámico `transferInfo=()=>''` y helper `proofPrompt()` en `createPosDomain()` (`rt-domain-pos.js`) y se usó en `nextPrompt()` para `need_proof` tanto en `chat.draft` (`transfer` y `mixed`) como en `chat.payChange`.
- Se conectó `api.transferInfo` desde `commercial.js:getRuntimeBridge()` hacia `tars-runtime-bridge.js` (`createPosDomain` y aviso de comprobante rechazado en `syncOne()`).

## Pruebas aprobadas y fallidas (última ejecución)

- **Aprobadas (simuladas/locales):** `34 / 34` (`qa/runtime-v27-p0-test.js`: 3/3, `qa/tars-runtime-bridge-test.js`: 26/26, `qa/tars-sin-flujo-anterior-test.js`: 5/5).
- **Fallidas:** `0`.
- **No ejecutadas / pendientes de entorno o validación real:** `qa/websocket-test.js`, `qa/commercial-test.js` #4 (`ws` ausente); validación real (Cloudflare Workers AI, Baileys, USB, Android/iOS reales, Xcode).

## Comandos ejecutados

- `node --test qa/runtime-v27-p0-test.js` (antes del fix: `0 / 3 pass, 3 fail`)
- `node --test qa/runtime-v27-p0-test.js qa/tars-runtime-bridge-test.js qa/tars-sin-flujo-anterior-test.js` (después del fix: `34 / 34 pass`)

## Problemas pendientes

- Quedan abiertos `P0-2` a `P0-9`.

## Próxima acción exacta

Iniciar **`P0-2` (`GAP 3b` — cambio de pago `cash → transfer/mixed` en pedido registrado y `!pospago` con `mixed`)**:
1. Revisar `tars-runtime-bridge.js:145-152`, `commercial.js:1703,2224` (`!pospago` y `appAction('proof')`).
2. Añadir pruebas en `server/qa/runtime-v27-p0-test.js` reproduciendo `GAP 3b` y verificando `GAP 19` (aviso único en rechazo).
3. Implementar fix, ejecutar pruebas, actualizar `continuidad/`, commit y push a `migration/runtime-v27`.

## Resumen de avance P0

| ID | Hallazgo | Estado |
| --- | --- | --- |
| P0-1 | GAP 1: `transferInfo()` en `need_proof` (`transfer`/`mixed`, borrador, `payChange` y rechazo) | terminado (mock) |
| P0-2 | GAP 3b: `cash → transfer/mixed` (`stage='verify_transfer'`, `!pospago` mixto) | pendiente |
| P0-3 | GAP 7: Inbox huérfano tras `claim` + `draftQuote` | pendiente |
| P0-4 | GAP 6 / GAP 20: Sincronía RT↔POS de domicilio compartido y exclusión de `settleShared` | pendiente |
| P0-5 | GAP 15: Arranque de `sweep()`, `start()`, `repairLegacy()` al iniciar / `pump()` + atomicidad `db.next` | pendiente |
| P0-6 | GAP 8: Sincronía `!poshumano`/`!posretomar`/`changeHuman`/`finishHuman` ↔ `staffTakeover`/`staffRelease` | pendiente |
| P0-7 | GAP 17 / Paridad iOS: UI `verify_transfer`/`proof` y `quote` en `OrderDetail` + visibilidad Inbox | pendiente |
| P0-8 | GAP 23: Cumplimiento de `redactPersonalData` en `intelligence.runtimeDecide()` | pendiente |
| P0-9 | Validación real (Cloudflare AI, Baileys, USB, Android/iOS físicos, Xcode) | pendiente de validación real |
