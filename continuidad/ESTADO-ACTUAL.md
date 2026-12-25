# Estado Actual — Migración TARS POS a Runtime v27

## Último punto de control

- **Fecha y hora:** 2026-12-25 23:58 UTC
- **Rama actual:** `migration/runtime-v27`
- **Commit base de referencia:** `7f9d2a11060d85ccd208b68b0cf21d7abc764997` (P0-1; base auditada `38d27d2a3daeb8df44836683862bd431e8f819df`)
- **Fase actual:** P0 — Bloqueantes de operación, dinero, consistencia y privacidad
- **Tarea actual:** `P0-2` (`GAP 3b` / `GAP 19`) — Cambio `cash → transfer/mixed` a `verify_transfer`, soporte `mixed` en `!pospago` y aviso único en rechazo con reenvío limpio
- **Estado:** `terminado` (en pruebas simuladas locales; pendiente de validación real en `P0-9`)

## Archivos modificados en este punto de control

- `server/commercial/rt-domain-pos.js`
- `server/commercial/tars-runtime-bridge.js`
- `server/commercial/commercial.js`
- `server/qa/runtime-v27-p0-test.js`
- `continuidad/ESTADO-ACTUAL.md`, `continuidad/PLAN-MIGRACION.md`, `continuidad/RESULTADOS-QA.md`, `continuidad/PENDIENTES.md`

## Verificaciones y correcciones realizadas

- Se añadieron 3 pruebas permanentes en `server/qa/runtime-v27-p0-test.js` (`cash→transfer`, `cash→mixed` + `!pospago`, y rechazo con aviso único + reenvío); las 3 fallaron antes del fix (`o.stage === 'confirmed'`).
- En `rt-domain-pos.js:onProof`, `cash→transfer/mixed` pasa `o.status='verifying'` y el reenvío tras rechazo (`o.proofRejected && o.status==='verifying'`) no dispara `handoff:true`.
- En `tars-runtime-bridge.js:runtimeToPos`, al cambiar de `cash` a `transfer`/`mixed` sin verificar, `o.stage='verify_transfer'`, se borra `o.fulfillment`, `o.verified=false` y se adjunta `o.proof`.
- En `commercial.js` (`!pospago`), se reemplazó `o.payment!=='transfer'` por `!hasTransfer(o)`.

## Pruebas aprobadas y fallidas (última ejecución)

- **Aprobadas (simuladas/locales):** `37 / 37` (`qa/runtime-v27-p0-test.js`: 6/6, `qa/tars-runtime-bridge-test.js`: 26/26, `qa/tars-sin-flujo-anterior-test.js`: 5/5).
- **Fallidas:** `0`.
- **No ejecutadas / pendientes de entorno o validación real:** `qa/websocket-test.js`, `qa/commercial-test.js` #4 (`ws` ausente); validación real (Cloudflare Workers AI, Baileys, USB, Android/iOS reales, Xcode).

## Comandos ejecutados

- `node --test qa/runtime-v27-p0-test.js` (antes del fix: `3 pass, 3 fail`)
- `node --test qa/runtime-v27-p0-test.js qa/tars-runtime-bridge-test.js qa/tars-sin-flujo-anterior-test.js` (después del fix: `37 / 37 pass`)

## Problemas pendientes

- Quedan abiertos `P0-3` a `P0-9`.

## Próxima acción exacta

Iniciar **`P0-3` (`GAP 7` — Inbox huérfano tras `claim` + `draftQuote`)**:
1. Revisar `tars-runtime-bridge.js:168-190` (`dropStub`, `staffQuote`) y `commercial.js:935,957,994-1003,2211`.
2. Añadir pruebas en `server/qa/runtime-v27-p0-test.js` reproduciendo `claim` + `draftQuote` sobre un stub de cotización del runtime.
3. Confirmar fallo antes del fix, implementar limpieza/re-vinculación de `humanChats[chat]`, ejecutar pruebas, actualizar `continuidad/`, commit y push a `migration/runtime-v27`.

## Resumen de avance P0

| ID | Hallazgo | Estado |
| --- | --- | --- |
| P0-1 | GAP 1: `transferInfo()` en `need_proof` (`transfer`/`mixed`, borrador, `payChange` y rechazo) | terminado (mock) |
| P0-2 | GAP 3b / GAP 19: `cash → transfer/mixed` (`stage='verify_transfer'`, `!pospago` mixto, reenvío sin handoff) | terminado (mock) |
| P0-3 | GAP 7: Inbox huérfano tras `claim` + `draftQuote` | pendiente |
| P0-4 | GAP 6 / GAP 20: Sincronía RT↔POS de domicilio compartido y exclusión de `settleShared` | pendiente |
| P0-5 | GAP 15: Arranque de `sweep()`, `start()`, `repairLegacy()` al iniciar / `pump()` + atomicidad `db.next` | pendiente |
| P0-6 | GAP 8: Sincronía `!poshumano`/`!posretomar`/`changeHuman`/`finishHuman` ↔ `staffTakeover`/`staffRelease` | pendiente |
| P0-7 | GAP 17 / Paridad iOS: UI `verify_transfer`/`proof` y `quote` en `OrderDetail` + visibilidad Inbox | pendiente |
| P0-8 | GAP 23: Cumplimiento de `redactPersonalData` en `intelligence.runtimeDecide()` | pendiente |
| P0-9 | Validación real (Cloudflare AI, Baileys, USB, Android/iOS físicos, Xcode) | pendiente de validación real |
