# Plan de Migración: TARS POS → Runtime v27

Derivado de `continuidad/AUDITORIA.md` (commit base `38d27d2a3daeb8df44836683862bd431e8f819df`) y ampliado según instrucción explícita del usuario para incluir `redactPersonalData` (`GAP 23`) dentro de **P0**.

> **Regla de compuerta:** No avanzar a **P1** hasta completar **P0** y entregar sus resultados para revisión. No eliminar el motor anterior hasta **P3**.

---

## Fase P0 — Bloqueantes de operación, dinero, consistencia y privacidad (ACTIVA)

Cada tarea sigue el ciclo: identificar archivos → crear prueba que reproduzca → verificar fallo → implementar fix → ejecutar pruebas → actualizar continuidad → commit + push → verificar en GitHub.

- [x] **P0-1 — Datos bancarios (`transferInfo`) en `need_proof` (`GAP 1`, ítems #15 y #16)** *(terminado en pruebas simuladas; pendiente validación real)*
  - Archivos previstos: `server/commercial/rt-domain-pos.js`, `server/commercial/tars-runtime-bridge.js`, `server/commercial/whatsapp-menu.js` (solo lectura si ya expone `view().transferInfo`).
  - Alcance: Inyectar `transferInfo` en `createPosDomain` y enviarlo al entrar a `need_proof`, tanto en borrador nuevo (`transfer` y `mixed`) como en `payChange`.
  - Prueba permanente: `server/qa/runtime-v27-p0-test.js`.

- [x] **P0-2 — Cambio de pago `cash → transfer/mixed` en pedido registrado (`GAP 3b`, ítem #17)** *(terminado en pruebas simuladas; pendiente validación real)*
  - Archivos previstos: `server/commercial/tars-runtime-bridge.js`, `server/commercial/commercial.js` (`!pospago`).
  - Alcance: En `runtimeToPos`, al cambiar desde `cash` a `transfer`/`mixed`, pasar `o.stage='verify_transfer'`, eliminar `o.fulfillment`, mantener `o.verified=false`; permitir `mixed` en `!pospago` (y verificar aprobación/rechazo posterior desde app y WhatsApp).
  - Verificar también no duplicar avisos en rechazo (`GAP 19`).

- [x] **P0-3 — Inbox huérfano tras `claim` + `draftQuote` (`GAP 7`, ítem #11)** *(terminado en pruebas simuladas; pendiente validación real)*
  - Archivos previstos: `server/commercial/tars-runtime-bridge.js`, `server/commercial/commercial.js`.
  - Alcance: En `staffQuote()` / `dropStub()`, limpiar o re-vincular `humanChats[chat]` antes de eliminar el stub para que el cliente no quede atrapado en `humanIncoming` con `inboxList()` en 0.

- [x] **P0-4 — Sincronía RT↔POS de domicilio compartido (`GAP 6` y `GAP 20`, ítem #8)** *(terminado en pruebas simuladas; pendiente validación real)*
  - Archivos previstos: `server/commercial/tars-runtime-bridge.js`, `server/commercial/commercial.js`, `server/commercial/rt-domain-pos.js`.
  - Alcance: Unificar dueño del cobro compartido; sincronizar RT→POS en `pump()` (incluyendo `joinedWith`, `deliveryFee`, `extraCash`, `payment`, `transferAmount`) y excluir `o.engine==='runtime'` de `settleShared()`.

- [x] **P0-5 — Arranque de `sweep()`, `start()` y `repairLegacy()` tras reinicio (`GAP 15`, ítems #31 y #39)** *(terminado en pruebas simuladas; pendiente validación real)*
  - Archivos previstos: `server/commercial/tars-runtime-bridge.js`, `server/commercial/commercial.js`.
  - Alcance: Garantizar que `ensureRuntime()` + `start()` + `repairLegacy()` se ejecuten al inicializar POS y en `pump()` independientemente de si hay pedidos registrados en `orders.json`. Revisar atomicidad de `db.next` en `newOrderId()`.

- [x] **P0-6 — Sincronización bidireccional de atención humana (`GAP 8`, ítems #26 y #43)** *(terminado en pruebas simuladas; pendiente validación real)*
  - Archivos previstos: `server/commercial/commercial.js`, `server/commercial/tars-runtime-bridge.js`.
  - Alcance: Sincronizar `changeHuman()` y `finishHuman()` (incluyendo `!poshumano`, `!posretomar`, `close`) con `runtime.staffTakeover(chat)` y `runtime.staffRelease(chat)` en `runtime-state.json` de inmediato.

- [x] **P0-7 — Paridad crítica iOS para `verify_transfer`/`proof` y `quote` (`GAP 17`, ítems #18 y #11)** *(código implementado y verificado estáticamente; `pendiente de validación real` en Xcode/iOS)*
  - Archivos previstos: `ios/Sources/TARSApp.swift` (y revisión de `server/commercial/commercial.js` para visibilidad de `verify_transfer` en Inbox).
  - Alcance: Permitir aprobar/rechazar comprobantes (`verify_transfer`/`proof`) y cotizar `quote` desde `OrderDetail` en iOS; evaluar y documentar/ajustar visibilidad de `verify_transfer` en Inbox para ambas apps sin romper flujos existentes.
  - Nota: en este entorno Linux no hay Xcode/`swiftc` para compilar iOS ni dispositivo físico; la validación de compilación y UI real quedará marcada como `pendiente de validación real`.

- [x] **P0-8 / P0-8-R1 — Cumplimiento de `redactPersonalData` sin pérdida de inteligencia conversacional (`GAP 23`, ítem #42)** *(terminado en pruebas simuladas; `redactPersonalData: false` por defecto; pendiente validación real con Cloudflare AI)*
  - Archivos modificados: `server/commercial/pii-redactor.js`, `server/commercial/intelligence.js`, `server/ACTUALIZACION-TARS-RUNTIME.md`, `server/qa/runtime-v27-p0-test.js`, `server/qa/p0-8-r1-privacy-test.js`.
  - Alcance: Capa de privacidad reversible desacoplada con escaneo acotado por fronteras de cláusula (`scanNameEnd`/`scanAddressEnd`), preservación de productos, precios, pagos y contexto comercial, protección de campos distintos de `message.text`, reintentos redactados y limpieza de marcadores desconocidos en `reply.args.text` (`DEC-009`).

- [x] **P0-8-R2 — Corregir la distribución del módulo y coincidencias parciales de datos conocidos** *(terminado en QA local; pendiente validación real)*
  - `install.sh prepare`, `upgrade.sh` y `termux/build-package.sh`: distribuir `pii-redactor.js` y asegurar el cierre de dependencias comerciales locales.
  - `pii-redactor.js`: límites Unicode completos, NFC de valores conocidos y preservación de texto con privacidad apagada. No activar por defecto ni clasificar nombres sueltos sin contexto.
  - Prueba permanente: `server/qa/p0-8-r2-privacy-test.js` (9/9; instaladores reales sobre datos sintéticos con dependencias externas y supervisor simulados).

- [ ] **P0-9 — Batería de validación real (externa, bloqueada en este VM)**
  - Cloudflare Workers AI real (`@cf/google/gemma-4-26b-a4b-it`), WhatsApp Baileys real, impresora USB física, compilación Xcode e iOS/Android físicos.
  - Estado esperado al cerrar P0 local: `pendiente de validación real`.

---

## Fase P1 — Funcionalidades parcialmente migradas o bloqueadas (NO INICIAR ANTES DE REVISIÓN DE P0)

- [ ] `editableConfirmed()` / `proposeChange` y cambios de ubicación asistidos (`GAP 11`, ítems #13 y #21).
- [ ] Enviar `staffAction('prepare')` con `eta` desde `syncOne()` (`GAP 5`, ítem #23).
- [ ] Migrar `expireHuman()` a `runtime.notify` y `staffRelease` (`GAP 14`, ítem #27).
- [ ] Respetar `profile().pickup === false` y `delivery === false` (`GAP 21`, ítem #3).
- [ ] Validar rango `lat`/`lng` antes de `onLocation` (`GAP 10`, ítems #10 y #38) y mensaje específico para `liveLocationMessage`.
- [ ] Mover `RUNTIME_ON()` antes de la guarda `drafts.length > 1` (`GAP 9`, ítem #41) y enrutar aviso de `bridge:207` vía `runtime.notify`.
- [ ] Atomicidad en `staffTake` (`takeOrder`) ante fallo de `sendMessage` y limpieza de `quote` stub (`GAP 12`, `GAP 18`, ítem #28).
- [ ] Paridad Android/iOS de `cancelOrder`, `changeDone`, `refundDone`, `refundPending` (`GAP 4`, ítems #20 y #22), filtrar `"Cancelado"` en Android `states()` para pedidos pagados, y definir/retirar acción fantasma `registerRefund`.

---

## Fase P2 — Paridad de experiencia, despliegue y pruebas

- [ ] Integrar `whatsapp-menu.json` (`welcome`, `menuText`, imagen, `menuMode`, `farewell`) en Runtime v27 (`GAP 2`, ítems #1, #2, #46) y `summary()` con distancia `km`/atribución Geoapify-OSM.
- [ ] Soporte opcional de monto en efectivo / cálculo de vueltas (`o.cash`, `GAP 16`, ítem #14).
- [ ] Exponer `dispatch_group` en API, Android e iOS (ítem #9).
- [ ] Paridad de campos de negocio: `eta` en iOS; `promotions`/`policies` en Android e iOS; `mixed`/`observations` en `takeOrder` (ítems #3, #25, #28, #45).
- [ ] Enrutar `unsupported()` por `runtime.notify` (ítem #37) y definir manejo de fotos no-comprobante (ítem #35).
- [ ] Definir `!posdemo` (`active.test`, ítem #44) y configurar `export TARS_ENGINE=runtime` en `install.sh`/`upgrade.sh`.
- [ ] Reescribir `server/qa/tars-sin-flujo-anterior-test.js` eliminando el `catch` permisivo y ampliando escáner a todos los módulos de `server/commercial/`.
- [ ] Instalar `ws` en entorno QA aislado y ejecutar `qa/websocket-test.js` y `qa/commercial-test.js` #4 (ítem #47).

---

## Fase P3 — Limpieza final (solo tras P0–P2 y validación real)

- [ ] Separar `hedged`/`hedgeMs` de `tars-brain.js` y `runtimeDecide` de `intelligence.js`.
- [ ] Retirar `draft-flow.js`, `autonomous-agent.js`, `tool-schemas.js`, `order-interpreter.js`, rutas legacy de `commercial.js` y `server/server.js.bak`.
