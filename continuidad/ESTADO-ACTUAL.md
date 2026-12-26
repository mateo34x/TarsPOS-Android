# Estado Actual — Migración TARS POS a Runtime v27

## Último punto de control

- **Fecha y hora:** 2026-12-26 00:00 UTC
- **Rama actual:** `migration/runtime-v27`
- **Commit base de referencia:** `35f78927b09d9a5e53ffb88979a43ac8e45a7cd4` (P0-3; base auditada `38d27d2a3daeb8df44836683862bd431e8f819df`)
- **Fase actual:** P0 — Bloqueantes de operación, dinero, consistencia y privacidad
- **Tarea actual:** `P0-4` (`GAP 6` / `GAP 20`) — Unificación y sincronía RT↔POS de domicilio compartido y exclusión de `settleShared` para `runtime`
- **Estado:** `terminado` (en pruebas simuladas locales; pendiente de validación real en `P0-9`)

## Archivos modificados en este punto de control

- `server/commercial/rt-domain-pos.js`
- `server/commercial/commercial.js`
- `server/commercial/tars-runtime-bridge.js`
- `server/qa/runtime-v27-p0-test.js`
- `continuidad/DECISIONES.md`, `continuidad/ESTADO-ACTUAL.md`, `continuidad/PLAN-MIGRACION.md`, `continuidad/RESULTADOS-QA.md`, `continuidad/PENDIENTES.md`

## Verificaciones y correcciones realizadas

- Se añadieron 2 pruebas permanentes en `server/qa/runtime-v27-p0-test.js` (`GAP 6` efectivo y `GAP 20` transferencia); ambas fallaron antes del fix (`o2.joinedWith` seguía `'0001'` en `GAP 6` y `undefined` por mutación de `settleShared()` en `GAP 20`).
- En `rt-domain-pos.js:chargeOrder()`, si `x.payment==='transfer'`, ahora pasa a `payment='mixed'` con `transferAmount=old` y `extraCash+=fee` (alineado con `commercial.js:chargeShared`).
- En `commercial.js:settleShared()`, se excluyen pedidos con `o.engine==='runtime'`.
- En `tars-runtime-bridge.js`, se añadió `syncSharedFields(ro, o)` y se invoca en `syncOrders()` (después de `syncOne()` / `leaveGroup()` para todos los pedidos) y en `runtimeToPos()`.

## Pruebas aprobadas y fallidas (última ejecución)

- **Aprobadas (simuladas/locales):** `57 / 57` (`qa/runtime-v27-p0-test.js`: 9/9, `qa/tars-runtime-bridge-test.js`: 26/26, `qa/tars-sin-flujo-anterior-test.js`: 5/5, `qa/tars-brain-test.js`: 17/17).
- **Fallidas:** `0`.
- **No ejecutadas / pendientes de entorno o validación real:** `qa/websocket-test.js`, `qa/commercial-test.js` #4 (`ws` ausente); validación real (Cloudflare Workers AI, Baileys, USB, Android/iOS reales, Xcode).

## Comandos ejecutados

- `node --test qa/runtime-v27-p0-test.js` (antes del fix: `7 pass, 2 fail`)
- `node --test qa/runtime-v27-p0-test.js qa/tars-runtime-bridge-test.js qa/tars-sin-flujo-anterior-test.js qa/tars-brain-test.js` (después del ajuste de regex del aviso: `57 / 57 pass`)

## Problemas pendientes

- Quedan abiertos `P0-5` a `P0-9`.

## Próxima acción exacta

Iniciar **`P0-5` (`GAP 15` — arranque de `sweep()`, `start()` y `repairLegacy()` al reiniciar sin pedidos registrados + atomicidad de `db.next`)**:
1. Revisar `tars-runtime-bridge.js:20-21,109,157-165,201,236-240` y `commercial.js:2282` (`tick`).
2. Añadir pruebas en `server/qa/runtime-v27-p0-test.js` reproduciendo reinicio con borrador abierto y 0 pedidos en `orders.json`.
3. Verificar fallo, implementar inicialización en `pump()` y verificar `repairLegacy()` / `start()` / `db.next`, ejecutar pruebas, actualizar `continuidad/`, commit y push a `migration/runtime-v27`.

## Resumen de avance P0

| ID | Hallazgo | Estado |
| --- | --- | --- |
| P0-1 | GAP 1: `transferInfo()` en `need_proof` (`transfer`/`mixed`, borrador, `payChange` y rechazo) | terminado (mock) |
| P0-2 | GAP 3b / GAP 19: `cash → transfer/mixed` (`stage='verify_transfer'`, `!pospago` mixto, reenvío sin handoff) | terminado (mock) |
| P0-3 | GAP 7: Inbox huérfano tras `claim` + `draftQuote` | terminado (mock) |
| P0-4 | GAP 6 / GAP 20: Sincronía RT↔POS de domicilio compartido y exclusión de `settleShared` | terminado (mock) |
| P0-5 | GAP 15: Arranque de `sweep()`, `start()`, `repairLegacy()` al iniciar / `pump()` + atomicidad `db.next` | pendiente |
| P0-6 | GAP 8: Sincronía `!poshumano`/`!posretomar`/`changeHuman`/`finishHuman` ↔ `staffTakeover`/`staffRelease` | pendiente |
| P0-7 | GAP 17 / Paridad iOS: UI `verify_transfer`/`proof` y `quote` en `OrderDetail` + visibilidad Inbox | pendiente |
| P0-8 | GAP 23: Cumplimiento de `redactPersonalData` en `intelligence.runtimeDecide()` | pendiente |
| P0-9 | Validación real (Cloudflare AI, Baileys, USB, Android/iOS físicos, Xcode) | pendiente de validación real |
