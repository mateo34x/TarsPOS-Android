# Pendientes — Migración TARS POS a Runtime v27

## Siguiente acción concreta (inmediata)

**Revisión del cierre de P0 y validación real (`P0-9`).**
No avanzar a **P1** hasta que el usuario revise y apruebe los resultados de P0 (`P0-1` a `P0-8-R2`).

## Cola de tareas P0

1. ~~`P0-1` (`GAP 1`): `transferInfo()` en `need_proof`.~~ *(terminado en pruebas simuladas)*
2. ~~`P0-2` (`GAP 3b` / `GAP 19`): Cambio de pago `cash → transfer/mixed`, `!pospago` mixto y rechazo sin handoff.~~ *(terminado en pruebas simuladas)*
3. ~~`P0-3` (`GAP 7`): Inbox huérfano tras `claim` + `draftQuote`.~~ *(terminado en pruebas simuladas)*
4. ~~`P0-4` (`GAP 6`, `GAP 20`): Sincronía RT↔POS de domicilio compartido y exclusión de `settleShared`.~~ *(terminado en pruebas simuladas)*
5. ~~`P0-5` (`GAP 15`): Arranque de `sweep()`, `start()`, `repairLegacy()` en `pump()` + `db.next` atómico sin colisiones.~~ *(terminado en pruebas simuladas)*
6. ~~`P0-6` (`GAP 8`): Sincronización bidireccional `changeHuman()` / `finishHuman()` ↔ `staffTakeover` / `staffRelease`.~~ *(terminado en pruebas simuladas)*
7. ~~`P0-7` (`GAP 17`, iOS): UI de `verify_transfer`/`proof` y `quote` en `OrderDetail` + `DEC-007`.~~ *(código listo; pendiente de validación real Xcode/iOS)*
8. ~~`P0-8` / `P0-8-R1` (`GAP 23`): Capa reversible de privacidad (`pii-redactor.js`) sin pérdida de inteligencia conversacional (`DEC-009`).~~ *(terminado en pruebas simuladas `18/18` + `67/67` + `15/15`; `redactPersonalData: false` por defecto; pendiente validar con Cloudflare AI real)*
   - ~~`P0-8-R2`: incluir el módulo en instaladores y overlay; coincidencias completas Unicode (9/9 pruebas nuevas y 100/100 regresiones).~~ *(QA local; privacidad sigue opt-in; nombres desconocidos sin contexto siguen siendo una limitación)*
9. **`P0-9` (Real QA):** Validación real con Cloudflare Workers AI (`@cf/google/gemma-4-26b-a4b-it`), WhatsApp Baileys, impresora USB física, compilación Xcode e iOS/Android físicos (`pendiente de validación real`).

## Cola de fases posteriores (bloqueadas hasta revisión de P0)

- **P1:** ítems 9–15 del informe (`editableConfirmed`/`proposeChange`, `prepare` con `eta`, `expireHuman`, `pickup:false`/`delivery:false`, validación `lat`/`lng`, `drafts.length>1` antes de `RUNTIME_ON`, atomicidad `staffTake`, paridad iOS/Android de cancelaciones/cambios/devoluciones y `registerRefund`).
- **P2:** ítems 17–24 (`whatsapp-menu.json`, `o.cash`, `dispatch_group`, paridad de campos de negocio, `unsupported()`, `!posdemo`, `TARS_ENGINE=runtime` en instaladores, reescritura de `tars-sin-flujo-anterior-test.js`, `ws` QA).
- **P3:** ítems 25–26 (separación de `hedged`/`hedgeMs` y `runtimeDecide`, limpieza final de legacy).
