# Resultados QA — Migración TARS POS a Runtime v27

> **Nota de honestidad:** Todas las ejecuciones registradas en este entorno Linux usan **modelos simulados / en memoria** (`scripted` / mocks) y no equivalen a validación real contra Cloudflare Workers AI, WhatsApp Baileys, impresora USB física ni dispositivos Android/iOS reales.

---

## 2026-12-25 23:55 UTC — Línea base antes de modificaciones P0

- **Rama:** `migration/runtime-v27` (base `38d27d2a3daeb8df44836683862bd431e8f819df`)
- **Entorno:** Linux Ubuntu 24.04, Node.js `v22.23.5` (sin `node_modules` instalados en `server/`)
- **Comando ejecutado** (cwd: `server/`):
  ```bash
  node --test qa/tars-runtime-bridge-test.js qa/tars-sin-flujo-anterior-test.js qa/mixed-payment-test.js
  ```
- **Resultado exacto:**
  - `tests`: `34`
  - `pass`: `34`
  - `fail`: `0`
  - `skipped`: `0`
  - `duration_ms`: `7568.284331`
  - Detalle: `qa/tars-runtime-bridge-test.js` (26/26, modelo simulado), `qa/tars-sin-flujo-anterior-test.js` (5/5, contiene falsos positivos documentados en `continuidad/AUDITORIA.md`), `qa/mixed-payment-test.js` (3/3).

### Pruebas NO ejecutadas aún en este entorno
- `qa/websocket-test.js` y `qa/commercial-test.js` #4 — requieren dependencia `ws` (`node_modules` no instalado en este checkout).
- Compilación iOS (`TARSApp.swift`) — requiere macOS/Xcode.
- Pruebas con servicios reales (Cloudflare Workers AI, WhatsApp Baileys, impresora USB física, Android/iOS físicos) — `pendiente de validación real`.

---

## 2026-12-25 23:56 UTC — P0-1 (`GAP 1`: `transferInfo` en `need_proof`)

- **Antes del fix** (`node --test qa/runtime-v27-p0-test.js`):
  - `tests`: `3`, `pass`: `0`, `fail`: `3` (los 3 escenarios — transferencia nueva, mixto nuevo y `payChange` — omitían los datos bancarios de `whatsapp-menu.json`).
- **Después del fix** (`node --test qa/runtime-v27-p0-test.js qa/tars-runtime-bridge-test.js qa/tars-sin-flujo-anterior-test.js`):
  - `tests`: `34`, `pass`: `34`, `fail`: `0`, `duration_ms`: `7393.739613`.
  - Nota: pruebas con modelo simulado (`scripted`).

---

## 2026-12-25 23:58 UTC — P0-2 (`GAP 3b` / `GAP 19`: `cash → transfer/mixed` y `!pospago` mixto)

- **Antes del fix** (`node --test qa/runtime-v27-p0-test.js`):
  - `tests`: `6`, `pass`: `3`, `fail`: `3` (los 3 casos P0-2 fallaban porque el pedido seguía en `stage='confirmed'`).
- **Después del fix** (`node --test qa/runtime-v27-p0-test.js qa/tars-runtime-bridge-test.js qa/tars-sin-flujo-anterior-test.js`):
  - `tests`: `37`, `pass`: `37`, `fail`: `0`, `duration_ms`: `7318.776333`.
  - Nota: pruebas con modelo simulado (`scripted`).

---

## 2026-12-25 23:59 UTC — P0-3 (`GAP 7`: Inbox huérfano tras `claim` + `draftQuote`)

- **Antes del fix** (`node --test qa/runtime-v27-p0-test.js`):
  - `tests`: `7`, `pass`: `6`, `fail`: `1` (`humanChats quedó huérfano`).
- **Después del fix** (`node --test qa/runtime-v27-p0-test.js qa/tars-runtime-bridge-test.js qa/tars-sin-flujo-anterior-test.js`):
  - `tests`: `38`, `pass`: `38`, `fail`: `0`, `duration_ms`: `6222.551401`.
  - Nota: pruebas con modelo simulado (`scripted`).

---

## 2026-12-26 00:00 UTC — P0-4 (`GAP 6` / `GAP 20`: domicilio compartido RT↔POS y `settleShared`)

- **Antes del fix** (`node --test qa/runtime-v27-p0-test.js`):
  - `tests`: `9`, `pass`: `7`, `fail`: `2` (`GAP 6`: `o2.joinedWith === '0001'`; `GAP 20`: `o2.joinedWith === undefined` por mutación de `settleShared()`).
- **Después del fix** (`node --test qa/runtime-v27-p0-test.js qa/tars-runtime-bridge-test.js qa/tars-sin-flujo-anterior-test.js qa/tars-brain-test.js`):
  - `tests`: `57`, `pass`: `57`, `fail`: `0`, `duration_ms`: `8344.638164`.
  - Nota: primera ejecución post-fix dio 56/57 por regex de test demasiado amplia (`sale por separado` aparecía también en resumen y confirmación de comprobante); se ajustó la regex únicamente al aviso de despacho separado (`salió a reparto sin el pedido #0002`). Pruebas con modelo simulado.

---

## 2026-12-26 00:01 UTC — P0-5 (`GAP 15`: `sweep()`, `repairLegacy()`, `start()` y `db.next`)

- **Antes del fix** (`node --test qa/runtime-v27-p0-test.js`):
  - `tests`: `11`, `pass`: `9`, `fail`: `2` (`draft.reminded === undefined` tras reinicio sin pedidos; `Persistencia no confirmada` / `Consecutivo inválido` al recuperar pedido con `orders.json` atrasado).
- **Después del fix** (`node --test qa/runtime-v27-p0-test.js qa/tars-runtime-bridge-test.js qa/tars-sin-flujo-anterior-test.js`):
  - `tests`: `42`, `pass`: `42`, `fail`: `0`, `duration_ms`: `6804.278201`.
  - Nota: pruebas con modelo simulado (`scripted`).

---

## 2026-12-26 00:02 UTC — P0-6 (`GAP 8`: `!poshumano` / `!posretomar` / `changeHuman` / `finishHuman`)

- **Antes del fix** (`node --test qa/runtime-v27-p0-test.js`):
  - `tests`: `12`, `pass`: `11`, `fail`: `1` (`!poshumano` dejaba `mode='bot'` en `runtime-state.json`).
- **Después del fix** (`node --test qa/runtime-v27-p0-test.js qa/tars-runtime-bridge-test.js qa/tars-sin-flujo-anterior-test.js`):
  - `tests`: `43`, `pass`: `43`, `fail`: `0`, `duration_ms`: `7225.620992`.
  - Nota: pruebas con modelo simulado (`scripted`).

---

## 2026-12-26 00:03 UTC — P0-7 (`GAP 17`: UI iOS `OrderDetail` para `verify_transfer`/`proof` y `quote`)

- **Comando ejecutado:** `node --test qa/runtime-v27-p0-test.js`
- **Resultado:** `tests`: `13`, `pass`: `13`, `fail`: `0`, `duration_ms`: `2926.402133`.
- **Alcance real:** **Solo verificación estática** del código fuente de `ios/Sources/TARSApp.swift`. La compilación Swift/Xcode y la prueba en dispositivo/simulador iOS quedan **`pendiente de validación real`** (no hay macOS/Xcode en este VM).

---

## 2026-12-26 00:48 UTC — P0-8 (`GAP 23`: `redactPersonalData` en `intelligence.runtimeDecide()`)

- **Antes del fix** (`node --test qa/runtime-v27-p0-test.js`):
  - `tests`: `16`, `pass`: `13`, `fail`: `3`, `duration_ms`: `3640.436399` (los 3 casos P0-8 fallaron reproduciendo fuga de nombre, teléfono, dirección y correo hacia el payload enviado al modelo).
- **Después del fix** (batería completa en `server/`):
  ```bash
  node --test qa/runtime-v27-p0-test.js qa/tars-runtime-bridge-test.js qa/tars-sin-flujo-anterior-test.js qa/mixed-payment-test.js qa/tars-brain-test.js
  ```
  - `tests`: `67`, `pass`: `67`, `fail`: `0`, `skipped`: `0`, `duration_ms`: `10573.696093`.
  - Desglose:
    - `qa/runtime-v27-p0-test.js`: `16 / 16` (15 pruebas simuladas + 1 chequeo estático de `TARSApp.swift`).
    - `qa/tars-runtime-bridge-test.js`: `26 / 26` (modelo simulado).
    - `qa/tars-sin-flujo-anterior-test.js`: `5 / 5` (con puntos ciegos documentados en `AUDITORIA.md`).
    - `qa/mixed-payment-test.js`: `3 / 3`.
    - `qa/tars-brain-test.js`: `17 / 17`.
  - **Nota sobre primera ejecución intermedia:** dio `66 / 67` porque el test de flujo completo omitía el producto/cita `quotes.items` y usaba `chat` en vez de `chatId` en `rt.handle()`. Al depurarlo también se detectó y corrigió un falso positivo en la regex de IDs (`"pedido agrega"`), exigiendo al menos un dígito en el identificador.
- **Alcance real:** Pruebas con `fetcher` y modelos simulados (`scripted`). Queda **`pendiente de validación real`** verificar con Cloudflare Workers AI (`@cf/google/gemma-4-26b-a4b-it`) que el modelo respete los marcadores `[nombre_N]`/`[telefono_N]`/`[direccion_N]`, además de Baileys, USB, Xcode y dispositivos Android/iOS reales.

---

## 2026-12-26 02:02 UTC — P0-8-R1 (Corrección arquitectónica: `server/commercial/pii-redactor.js`)

- **Reproducción independiente de los 3 casos reportados (sobre `3b7dd1b`):**
  - Caso 1: `"Hola soy Laura Gomez y quiero dos arroces"` → `"Hola soy Laura Gomez y quiero dos arroces"` (fuga de nombre).
  - Caso 2: `"Me llamo Laura Gomez y quiero dos arroces"` → `"Me llamo [nombre_1]"` (pérdida de productos).
  - Caso 3: `"Entregar en Calle 10 #20-30 y pago en efectivo"` → `"Entregar en [direccion_1]"` (pérdida del método de pago).
- **Antes del fix** (`node --test qa/p0-8-r1-privacy-test.js`):
  - `tests`: `18`, `pass`: `4`, `fail`: `14`, `duration_ms`: `255.825125`.
- **Después del fix (batería principal):**
  ```bash
  node --test qa/p0-8-r1-privacy-test.js qa/runtime-v27-p0-test.js qa/tars-runtime-bridge-test.js qa/tars-sin-flujo-anterior-test.js qa/mixed-payment-test.js qa/tars-brain-test.js
  ```
  - `tests`: `85`, `pass`: `85`, `fail`: `0`, `skipped`: `0`, `duration_ms`: `11526.595904`.
  - Desglose: `p0-8-r1-privacy-test.js` (`18/18`), `runtime-v27-p0-test.js` (`16/16`), `tars-runtime-bridge-test.js` (`26/26`), `tars-sin-flujo-anterior-test.js` (`5/5`), `mixed-payment-test.js` (`3/3`), `tars-brain-test.js` (`17/17`).
- **Después del fix (pruebas comerciales adicionales):**
  ```bash
  node --test qa/hardening-test.js qa/session-guard-test.js qa/reconnect-policy-test.js qa/chat-regression-test.js
  ```
  - `tests`: `15`, `pass`: `15`, `fail`: `0`, `skipped`: `0`, `duration_ms`: `2152.229068`.
- **Nota sobre primera ejecución intermedia de R1:** dio `17/18` porque `"Pedro"` en `"Me llamo Pedro Ruiz"` coincidía con `"Arroz Don Pedro"` del catálogo; se habilitó `allowCatalog=true` únicamente tras disparadores explícitos de nombre personal (`me llamo`, `soy`, `nombre:`, etc.), manteniendo protección del catálogo en posiciones ambiguas (`para ...`).
- **Alcance real:** Pruebas locales simuladas (`scripted`). Validación definitiva con Cloudflare Workers AI y WhatsApp Baileys real permanece **`pendiente de validación real`**.







