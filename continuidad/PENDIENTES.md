# Pendientes — Migración TARS POS a Runtime v27

## Siguiente acción concreta (inmediata)

**`P0-1` (`GAP 1` — datos bancarios `transferInfo` en `need_proof`):**
1. Revisar `server/commercial/rt-domain-pos.js`, `server/commercial/tars-runtime-bridge.js` y `server/commercial/whatsapp-menu.js`.
2. Crear `server/qa/runtime-v27-p0-test.js` reproduciendo que el mensaje al entrar a `need_proof` (en `transfer` y `mixed`, borrador nuevo y `payChange`) no contiene los datos bancarios configurados en `whatsappMenu.view().transferInfo`.
3. Ejecutar la prueba y comprobar fallo esperado.
4. Implementar la inyección y envío de `transferInfo` en Runtime v27.
5. Ejecutar la prueba nueva + `qa/tars-runtime-bridge-test.js` + `qa/tars-sin-flujo-anterior-test.js`.
6. Actualizar `continuidad/`, hacer commit y publicar en `migration/runtime-v27`, verificando en GitHub.

## Cola de tareas P0

1. **`P0-1` (`GAP 1`):** `transferInfo()` en `need_proof` (borrador y `payChange`, `transfer` y `mixed`).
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
