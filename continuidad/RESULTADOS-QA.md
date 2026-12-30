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







---

## 2026-12-26 02:13 UTC — P0-8-R2 (distribución y coincidencias completas)

- **Base:** `83c22416b3e2de481ceaf88eaa092b5be0ece608`. ZIP contrastado con GitHub por SHA del árbol Git: `acc63f80a0609219f04dd1aaaca5ddb770b0cde6`, coincidencia exacta. Linux / Node.js v24.24.0.
- **Antes:** `node --test server/qa/p0-8-r2-privacy-test.js`: 9 pruebas, 1 aprobada, 8 fallidas. Reprodujo corrupción de palabras (`b[nombre_1]na`, `mañ[nombre_1]`), coincidencias parciales, acentos no normalizados y `MODULE_NOT_FOUND: ./pii-redactor` en ambos instaladores; overlay sin módulo.
- **Después:** misma suite 9/9, 0 fallos, 8327 ms. Incluye comparación del payload de `runtimeDecide` con privacidad true, false y ausente. Los instaladores Bash y `runtime.cjs --check` se ejecutaron sobre rutas y datos temporales reales; npm/pino/Baileys/supervisor son simulados. Se verificó conservación de negocio, pedidos y credenciales sintéticas al actualizar, carga de módulos locales y resolución transitiva de referencias locales en las tres distribuciones (excluye `index.js` histórico del overlay, dependiente del árbol del bot anterior).
- **Batería principal**:
  ```bash
  node --test server/qa/{p0-8-r1-privacy-test.js,runtime-v27-p0-test.js,tars-runtime-bridge-test.js,tars-sin-flujo-anterior-test.js,mixed-payment-test.js,tars-brain-test.js,hardening-test.js,session-guard-test.js,reconnect-policy-test.js,chat-regression-test.js}
  ```
  100/100, 0 fallos.
- **Batería adicional Intelligence/contrato/instalador**:
  ```bash
  node --test server/commercial/intelligence-test.cjs server/qa/autonomous-contract-test.cjs server/qa/installer-resume-test.cjs
  ```
  64/64, 0 fallos.
- **Comercial y WebSocket**:
  ```bash
  node --test server/qa/commercial-test.js server/qa/websocket-test.js
  ```
  174/176: 2 fallos por `Cannot find module 'ws'` (commercial-test.js:202 y websocket-test.js). No instaladas dependencias externas ni modificados lockfiles o pruebas existentes.
- **Sintaxis:** `node --check server/commercial/pii-redactor.js`, `node --check server/qa/p0-8-r2-privacy-test.js`, `bash -n` individual de install.sh, upgrade.sh y build-package.sh; `git diff --check`: OK.
- **Total después del fix:** 347/349, 2 pendientes por dependencia ausente. No se ejecutó una llamada a Cloudflare AI, WhatsApp real, despliegue ni prueba en el dispositivo. P0-9 pendiente; P1 bloqueada.

---

## 2026-12-28 00:43 (Colombia, UTC-5) — Cliente recurrente: conservar los datos del pedido nuevo

- **Base:** `c9c7ca99348c2f38695cf42205f8177ac3a38586`, rama `migration/runtime-v27`, árbol Git `c4af55ca813f814f72e704ea6931339bf5b50836` (copia local íntegra verificada contra GitHub).
- **Parche:** `TARS-Runtime-migration-recurrente-datos.patch`. `git apply --check`: OK; `git apply`: OK (solo `server/commercial/rt-domain-pos.js`, 34 inserciones, 9 eliminaciones).
- **Cambio:** `start_new_order` guarda los datos explícitos del nuevo pedido con las validaciones de `save_info`; la propuesta `reuse_data` conserva los campos ya proporcionados y ofrece datos anteriores para completar los faltantes. `answer_proposal` admite cambiar un campo de la propuesta sin perder los demás.
- **Sintaxis:** `node --check server/commercial/rt-domain-pos.js`: OK (Node.js v24.24.0).

### Batería solicitada (desde la raíz)

```bash
node --test server/qa/tars-runtime-bridge-test.js server/qa/tars-sin-flujo-anterior-test.js server/qa/runtime-v27-p0-test.js
```

- **Resultado:** 47/47 aprobadas, 0 fallidas, 0 omitidas, 0 canceladas; duration_ms: 295.70843.
- Desglose: puente Runtime 26/26; guardia flujo anterior 5/5; regresiones P0 16/16.
- **Verificación adicional directa del dominio (datos sintéticos, sin añadir ni modificar archivos de pruebas):** 3/3: pedido completo conserva nombre, teléfono, entrega, dirección, pago, monto mixto y observaciones sin propuesta de reutilización; pedido parcial solo ofrece teléfono y entrega y conserva nombre/pago al aceptar; cambio de nombre reutiliza los demás campos.
- No se modificaron pruebas existentes. Las verificaciones son locales/simuladas, no una validación con Cloudflare Workers AI, WhatsApp real o dispositivos. No se activa la privacidad, no se modifica `feature/tars-brain`, no se fusiona ni despliega ni se inicia P1.

---

## 2026-12-29 (Colombia) — Correcciones del chat del 28 de diciembre

- **Rama/base:** `migration/runtime-v27`, `d8a591edff889423c0f86ada1ad6c884ee868106`, con corrección del cliente recurrente incluida. Se verificaron los hashes de los archivos base contra GitHub.
- **Parche aplicado:** `TARS-Runtime-migration-correcciones-28dic-sobre-recurrente.patch` exclusivamente; no se aplicó el acumulado. `git apply --check` y `git apply`: OK. Solo dos archivos de código: `server/commercial/rt-domain-pos.js` y `server/commercial/rt-runtime.js` (39 inserciones, 13 eliminaciones).
- **Sintaxis:** `node --check` de ambos archivos, `git diff --check`: OK. Node.js v24.24.0.
- **Batería solicitada:**
  ```bash
  node --test server/qa/tars-runtime-bridge-test.js server/qa/tars-sin-flujo-anterior-test.js server/qa/runtime-v27-p0-test.js
  ```
  **47/47**, 0 fallos, 0 omitidas, 0 canceladas; 1345.518523 ms.
- **Batería ampliada (incluye la anterior, no se suman los totales):**
  ```bash
  node --test server/qa/{tars-runtime-bridge-test.js,tars-sin-flujo-anterior-test.js,runtime-v27-p0-test.js,mixed-payment-test.js,chat-regression-test.js,tars-brain-test.js,hardening-test.js,session-guard-test.js,reconnect-policy-test.js,p0-8-r1-privacy-test.js,p0-8-r2-privacy-test.js}
  ```
  **109/109**, 0 fallos, 0 omitidas, 0 canceladas; 10681.369458 ms.
- Las 114 pruebas y las 7 nuevas mencionadas por el autor del parche no se contabilizan como ejecutadas aquí: no se recibió `tests-migration-28dic.js`. No se añadieron ni modificaron pruebas existentes.
- Limitaciones: casos de tamaño dependen de la primera palabra del nombre del producto y de la evidencia textual; «yo paso» y la eliminación de «queda en» dependen de la instrucción al modelo (la expresión regular del dominio elimina prefijos pa/pal/para y variantes). Validación con modelo y WhatsApp reales pendiente.
- No se cambió la configuración de privacidad, las apps, los instaladores ni otras ramas. No se fusiona ni despliega.

---

## 2026-12-29 (Colombia) — Sincronización de Runtime v27 con Lab 04/05

- Rama `integration/android-lab04-real`, base `af43d1b79a87cb1878d105019301e3bed6f4d411`; ancestro común `d8a591edff889423c0f86ada1ad6c884ee868106`. Se aplica solamente el parche incremental publicado en `migration/runtime-v27` (`8a0d78579ec39fab78c878b417e198f2b41d957a`), sin fusionar ramas. `git apply --check`, aplicación, `node --check` de ambos JS y `git diff --check`: OK. Los dos blobs coinciden exactamente con los de migración.
- Ningún cambio de apps, instaladores, catálogo, imágenes o cuentas QR. Android 1.0.16 (47) sigue siendo compatible; no requiere nueva compilación.
- **118/118** pruebas, 0 fallos/omitidas/canceladas, 12070.009917 ms:
  ```bash
  node --test server/qa/{tars-runtime-bridge-test.js,tars-sin-flujo-anterior-test.js,runtime-v27-p0-test.js,mixed-payment-test.js,chat-regression-test.js,tars-brain-test.js,hardening-test.js,session-guard-test.js,reconnect-policy-test.js,p0-8-r1-privacy-test.js,p0-8-r2-privacy-test.js} server/commercial/{catalog-isolation-test.cjs,catalog-photo-test.cjs,payment-accounts-test.cjs} app/qa/{lab04-contract-test.cjs,lab05-contract-test.cjs}
  ```
- `bash server/installer/upgrade-integrity-test.sh`: OK (respaldo privado, integridad y detección de alteración deliberada). `node --test server/qa/installer-resume-test.cjs server/installer/readiness-test.cjs`: **4/4**. Total Node: 122/122; no se alteraron pruebas.
- El instalador existente verifica respaldo y restaura el código anterior si falla; pruebas locales/simuladas, no actualización en Termux real. Mantener `TARS_ENGINE=runtime`, `TARS_NO_LEGACY=1` y `redactPersonalData=false` en el dispositivo. Pendientes: pruebas reales con WhatsApp, modelo, caja y escaneo QR, así como siete pruebas opcionales no recibidas. Sin fusiones ni despliegues.

---

## 2026-12-29 (Colombia) — Lab 06 aprobado: Dashboard personalizado

- Rama `integration/android-lab04-real`, base `8b537b570807ef33074a995656a275d9c468adc0` (contenido idéntico a 39b9ed9); Android 1.0.18 (49). Se aplica la aprobación Lab 06 v1.2. UI nativa adaptable, no offsets absolutos. Se conserva acceso al detalle con el objeto completo del servidor y las acciones existentes.
- `read-model.js`: campo de lectura `recentOrders` para filter=none, hasta tres por creación descendente; incluye confirmados pendientes/preparando y verify_transfer, excluye despachados, entregados, cancelados y solicitudes sin registrar. Aislamiento real/prueba; no cambia paginación, totales ni Runtime.
- `node --test app/qa/home-recent-orders-test.cjs app/qa/lab06-dashboard-design-test.cjs`: 6/6; pruebas de diseño antes 0/3. Batería ampliada anterior de 118 + 6: **124/124**. `node --check server/commercial/read-model.js`, `git diff --check`, `bash server/installer/upgrade-integrity-test.sh`: OK. Las pruebas de diseño son contratos estáticos, no mediciones de píxeles.
- Para ver la sección se necesita actualizar servidor y APK. API compatible con apps anteriores; APK nueva tolera campo ausente. Compilación y validación física pendientes. Sin despliegue, sin merge, sin activar privacidad.
