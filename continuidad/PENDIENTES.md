# Pendientes — Migración TARS POS a Runtime v27

## Siguiente acción concreta (inmediata)

**`P0-2` (`GAP 3b` — cambio de pago `cash → transfer/mixed` en pedido registrado y `!pospago` con `mixed`):**
1. Revisar `server/commercial/tars-runtime-bridge.js:145-152` y `server/commercial/commercial.js:1703,2224`.
2. Añadir pruebas en `server/qa/runtime-v27-p0-test.js` reproduciendo `GAP 3b` (cambio `cash → transfer` y `cash → mixed` + comprobante, `appAction('proof')`, `!pospago`) y verificando `GAP 19` (rechazo avisa 1 sola vez).
3. Verificar fallo antes del fix, implementar corrección, ejecutar pruebas, actualizar `continuidad/`, hacer commit y push a `migration/runtime-v27`.

## Cola de tareas P0

1. ~~`P0-1` (`GAP 1`): `transferInfo()` en `need_proof`.~~ *(terminado en pruebas simuladas)*
2. **`P0-2` (`GAP 3b`):** Cambio de pago `cash → transfer/mixed` en pedido registrado (`stage='verify_transfer'`, borrar `fulfillment`, `verified=false`, soportar `mixed` en `!pospago`, confirmar `GAP 19` aviso único en rechazo).
3. **`P0-3` (`GAP 7`):** Inbox huérfano tras `claim` + `draftQuote` (`dropStub` / `humanChats`).
4. **`P0-4` (`GAP 6`, `GAP 20`):** Sincronía RT↔POS de domicilio compartido en `pump()` y desactivar `settleShared()` para `o.engine==='runtime'`.
5. **`P0-5` (`GAP 15`):** Arranque de `sweep()`, `start()`, `repairLegacy()` en inicialización POS / `pump()` sin pedidos registrados; revisar atomicidad de `db.next`.
6. **`P0-6` (`GAP 8`):** Sincronización bidireccional `changeHuman()` / `finishHuman()` (`!poshumano`, `!posretomar`, `close`) ↔ `runtime.staffTakeover` / `runtime.staffRelease`.
7. **`P0-7` (`GAP 17`, iOS):** UI de `verify_transfer`/`proof` y `quote` en `ios/Sources/TARSApp.swift` (`OrderDetail`) + decisión/ajuste de visibilidad de `verify_transfer` en Inbox.
8. **`P0-8` (`GAP 23`):** Cumplimiento de `redactPersonalData` en `intelligence.runtimeDecide()`.
9. **`P0-9` (Real QA):** Validación real con Cloudflare Workers AI, Baileys, USB, Android/iOS físicos y compilación Xcode (`pendiente de validación real`).

## Cola de fases posteriores (bloqueadas hasta revisión de P0)

- **P1:** ítems 9–15 del informe (`editableConfirmed`/`proposeChange`, `prepare` con `eta`, `expireHuman`, `pickup:false`/`delivery:false`, validación `lat`/`lng`, `drafts.length>1` antes de `RUNTIME_ON`, atomicidad `staffTake`, paridad iOS/Android de cancelaciones/cambios/devoluciones y `registerRefund`).
- **P2:** ítems 17–24 (`whatsapp-menu.json`, `o.cash`, `dispatch_group`, paridad de campos de negocio, `unsupported()`, `!posdemo`, `TARS_ENGINE=runtime` en instaladores, reescritura de `tars-sin-flujo-anterior-test.js`, `ws` QA).
- **P3:** ítems 25–26 (separación de `hedged`/`hedgeMs` y `runtimeDecide`, limpieza final de legacy).
