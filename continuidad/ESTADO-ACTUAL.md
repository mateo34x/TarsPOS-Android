# Estado Actual — Migración TARS POS a Runtime v27

## Último punto de control

- **Fecha y hora:** 2026-12-26 00:03 UTC
- **Rama actual:** `migration/runtime-v27`
- **Commit base de referencia:** `1874e4723651311bf54f7a3574292393120097d4` (P0-6; base auditada `38d27d2a3daeb8df44836683862bd431e8f819df`)
- **Fase actual:** P0 — Bloqueantes de operación, dinero, consistencia y privacidad
- **Tarea actual:** `P0-7` (`GAP 17`) — UI de `verify_transfer`/`proof` (aprobar/rechazar) y `quote` en iOS `OrderDetail` + decisión `DEC-007` sobre visibilidad en Inbox
- **Estado:** `pendiente de validación real` (código implementado y chequeo estático pasado; compilación Xcode y dispositivo iOS no disponibles en Linux)

## Archivos modificados en este punto de control

- `ios/Sources/TARSApp.swift`
- `server/qa/runtime-v27-p0-test.js`
- `continuidad/DECISIONES.md`, `continuidad/ESTADO-ACTUAL.md`, `continuidad/PLAN-MIGRACION.md`, `continuidad/RESULTADOS-QA.md`, `continuidad/PENDIENTES.md`

## Verificaciones y correcciones realizadas

- Se añadieron en `ios/Sources/TARSApp.swift` (`OrderDetail`) las secciones:
  - `quote` (enlace Maps validado con `abs(lat)<=90 && abs(lng)<=180`, campo numérico `0..99999999`, `ConfirmAction` enviando `action:"quote"`, `expected:"quote"`, `revision`).
  - `verify_transfer` (`Aprobar transferencia` / `Solicitar otro comprobante` enviando `action:"proof"`, `expected:"verify_transfer"`, `value:"approve"|"reject"`).
- Se documentó `DEC-007`: los pedidos `verify_transfer` permanecen en `Pedidos → Detalle` (sin mezclar `db.orders` en `draftOrder` de `inboxList`).
- Se añadió chequeo estático en `server/qa/runtime-v27-p0-test.js`. No reemplaza compilación Xcode ni prueba en iOS físico.

## Pruebas aprobadas y fallidas (última ejecución)

- **Aprobadas (simuladas/estáticas locales):** `13 / 13` en `qa/runtime-v27-p0-test.js` (incluye chequeo estático de `TARSApp.swift`).
- **Fallidas:** `0`.
- **Pendientes de validación real:** compilación Swift/Xcode y prueba UI en iOS real para `P0-7`; `qa/websocket-test.js` / `commercial-test.js` #4 (`ws` ausente); Cloudflare AI, Baileys, USB y Android/iOS físicos.

## Comandos ejecutados

- `node --test qa/runtime-v27-p0-test.js` (`13 / 13 pass`)

## Problemas pendientes

- Queda abierto **`P0-8` (`GAP 23` — cumplimiento de `redactPersonalData` en `intelligence.runtimeDecide()`)** y **`P0-9` (validación real)**.

## Próxima acción exacta

Iniciar **`P0-8` (`GAP 23` — cumplimiento de `redactPersonalData` en `intelligence.runtimeDecide()`)**:
1. Inspeccionar `server/commercial/intelligence.js` (alrededor de `redactNaturalText` y `runtimeDecide`) y `server/commercial/tars-runtime-bridge.js:26-34`.
2. Diseñar cuidadosamente la redacción reversible o segura para que `config().redactPersonalData === true` **no envíe datos personales sin redactar al modelo** (`view.message.text` y `history`), **sin romper `grounded` (`save_info`) ni el guardado real del pedido** (porque `rt-domain-pos.js` guarda los datos reales desde `message.text`!). Documentar la estrategia en `DECISIONES.md`.
3. Añadir pruebas permanentes en `server/qa/runtime-v27-p0-test.js`, verificar fallo antes del fix, implementar, probar, actualizar `continuidad/`, commit y push.

## Resumen de avance P0

| ID | Hallazgo | Estado |
| --- | --- | --- |
| P0-1 | GAP 1: `transferInfo()` en `need_proof` (`transfer`/`mixed`, borrador, `payChange` y rechazo) | terminado (mock) |
| P0-2 | GAP 3b / GAP 19: `cash → transfer/mixed` (`stage='verify_transfer'`, `!pospago` mixto, reenvío sin handoff) | terminado (mock) |
| P0-3 | GAP 7: Inbox huérfano tras `claim` + `draftQuote` | terminado (mock) |
| P0-4 | GAP 6 / GAP 20: Sincronía RT↔POS de domicilio compartido y exclusión de `settleShared` | terminado (mock) |
| P0-5 | GAP 15: Arranque de `sweep()`, `start()`, `repairLegacy()` en `pump()` + `db.next` atómico | terminado (mock) |
| P0-6 | GAP 8: Sincronía `!poshumano`/`!posretomar`/`changeHuman`/`finishHuman` ↔ `staffTakeover`/`staffRelease` | terminado (mock) |
| P0-7 | GAP 17 / Paridad iOS: UI `verify_transfer`/`proof` y `quote` en `OrderDetail` + `DEC-007` | pendiente de validación real (Xcode/iOS) |
| P0-8 | GAP 23: Cumplimiento de `redactPersonalData` en `intelligence.runtimeDecide()` | pendiente |
| P0-9 | Validación real (Cloudflare AI, Baileys, USB, Android/iOS físicos, Xcode) | pendiente de validación real |
