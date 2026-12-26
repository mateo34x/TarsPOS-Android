# Pendientes — Migración TARS POS a Runtime v27

## Siguiente acción concreta (inmediata)

**`P0-6` (`GAP 8` — sincronización bidireccional `!poshumano` / `!posretomar` / `changeHuman` / `finishHuman` ↔ `staffTakeover` / `staffRelease`):**
1. Revisar `server/commercial/commercial.js:1017-1025,1128-1134,1704` y `server/commercial/tars-runtime-bridge.js`.
2. Añadir pruebas en `server/qa/runtime-v27-p0-test.js` reproduciendo `!poshumano` (debe marcar `ch.mode='human'` de inmediato y frenar `sweep()`) y `!posretomar` / `finishHuman` (debe volver a `ch.mode='bot'` de inmediato).
3. Verificar fallo, implementar fix, ejecutar pruebas, actualizar `continuidad/`, commit y push a `migration/runtime-v27`.

## Cola de tareas P0

1. ~~`P0-1` (`GAP 1`): `transferInfo()` en `need_proof`.~~ *(terminado en pruebas simuladas)*
2. ~~`P0-2` (`GAP 3b` / `GAP 19`): Cambio de pago `cash → transfer/mixed`, `!pospago` mixto y rechazo sin handoff.~~ *(terminado en pruebas simuladas)*
3. ~~`P0-3` (`GAP 7`): Inbox huérfano tras `claim` + `draftQuote`.~~ *(terminado en pruebas simuladas)*
4. ~~`P0-4` (`GAP 6`, `GAP 20`): Sincronía RT↔POS de domicilio compartido y exclusión de `settleShared`.~~ *(terminado en pruebas simuladas)*
5. ~~`P0-5` (`GAP 15`): Arranque de `sweep()`, `start()`, `repairLegacy()` en `pump()` + `db.next` atómico sin colisiones.~~ *(terminado en pruebas simuladas)*
6. **`P0-6` (`GAP 8`):** Sincronización bidireccional `changeHuman()` / `finishHuman()` (`!poshumano`, `!posretomar`, `close`) ↔ `runtime.staffTakeover` / `runtime.staffRelease`.
7. **`P0-7` (`GAP 17`, iOS):** UI de `verify_transfer`/`proof` y `quote` en `ios/Sources/TARSApp.swift` (`OrderDetail`) + decisión/ajuste de visibilidad de `verify_transfer` en Inbox.
8. **`P0-8` (`GAP 23`):** Cumplimiento de `redactPersonalData` en `intelligence.runtimeDecide()`.
9. **`P0-9` (Real QA):** Validación real con Cloudflare Workers AI, Baileys, USB, Android/iOS físicos y compilación Xcode (`pendiente de validación real`).

## Cola de fases posteriores (bloqueadas hasta revisión de P0)

- **P1:** ítems 9–15 del informe (`editableConfirmed`/`proposeChange`, `prepare` con `eta`, `expireHuman`, `pickup:false`/`delivery:false`, validación `lat`/`lng`, `drafts.length>1` antes de `RUNTIME_ON`, atomicidad `staffTake`, paridad iOS/Android de cancelaciones/cambios/devoluciones y `registerRefund`).
- **P2:** ítems 17–24 (`whatsapp-menu.json`, `o.cash`, `dispatch_group`, paridad de campos de negocio, `unsupported()`, `!posdemo`, `TARS_ENGINE=runtime` en instaladores, reescritura de `tars-sin-flujo-anterior-test.js`, `ws` QA).
- **P3:** ítems 25–26 (separación de `hedged`/`hedgeMs` y `runtimeDecide`, limpieza final de legacy).
