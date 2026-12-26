# Estado Actual — Migración TARS POS a Runtime v27

## Último punto de control

- **Fecha y hora:** 2026-12-26 02:03 UTC
- **Rama actual:** `migration/runtime-v27`
- **Commit base de referencia:** `3b7dd1bec55416b9eee7fc66e02c19f507c1b3cc` (`P0-8`; base auditada `38d27d2a3daeb8df44836683862bd431e8f819df`)
- **Fase actual:** P0 — Bloqueantes de operación, dinero, consistencia y privacidad (**cerrada en local/simulado; pendiente revisión y validación real**)
- **Tarea actual:** `P0-8-R1` — Corrección arquitectónica de la capa reversible de privacidad (`server/commercial/pii-redactor.js`) sin pérdida de inteligencia conversacional
- **Estado:** `terminado` (pruebas simuladas locales; `P0-7` y `P0-9` quedan `pendiente de validación real`; `redactPersonalData` sigue desactivado por defecto)

## Archivos modificados en este punto de control

- `server/commercial/pii-redactor.js` *(nuevo módulo desacoplado)*
- `server/commercial/intelligence.js` *(delega en `pii-redactor.js`, sin lógica voraz en línea)*
- `server/qa/p0-8-r1-privacy-test.js` *(nueva suite de 18 casos comparando `redactPersonalData=true` vs `false`)*
- `continuidad/DECISIONES.md`, `continuidad/ESTADO-ACTUAL.md`, `continuidad/PLAN-MIGRACION.md`, `continuidad/RESULTADOS-QA.md`, `continuidad/PENDIENTES.md`

## Verificaciones y correcciones realizadas

- Se reprodujeron independientemente los 3 defectos reportados en `3b7dd1b` (más el caso combinado): fuga de `"Laura Gomez"` tras `"soy"`, borrado de `"y quiero dos arroces"` tras `"Me llamo"`, y borrado de `"y pago en efectivo"` tras `"Entregar en Calle 10 #20-30"`.
- **Causa raíz:** las regex voraces `[^\n,;]+` (heredadas de `redactNaturalText`) asumían que todo dato personal terminaba en coma, punto y coma o salto de línea; además faltaban disparadores naturales (`soy`), soporte de minúsculas y protección contra marcadores desconocidos en `reply.args.text`.
- **Solución (`DEC-009`):** se extrajo `server/commercial/pii-redactor.js` con escaneo acotado por fronteras de cláusula (`scanNameEnd` y `scanAddressEnd`), preservación de productos del catálogo (`extractCatalogWords`) y precios, detección de coordenadas en texto, y limpieza de marcadores desconocidos en `reply.args.text`. `redactPersonalData` permanece `false` por defecto.
- La suite `qa/p0-8-r1-privacy-test.js` pasó de `4 pass / 14 fail` (antes del fix) a **`18 pass / 0 fail`** (después del fix).

## Pruebas aprobadas y fallidas (última ejecución)

- **Batería principal (`85 / 85 pass`, `0 fail`, `duration_ms: 11526.595904`):**
  - `qa/p0-8-r1-privacy-test.js`: `18 / 18`
  - `qa/runtime-v27-p0-test.js`: `16 / 16`
  - `qa/tars-runtime-bridge-test.js`: `26 / 26`
  - `qa/tars-sin-flujo-anterior-test.js`: `5 / 5` *(con puntos ciegos documentados en `AUDITORIA.md`)*
  - `qa/mixed-payment-test.js`: `3 / 3`
  - `qa/tars-brain-test.js`: `17 / 17`
- **Pruebas comerciales adicionales (`15 / 15 pass`, `0 fail`, `duration_ms: 2152.229068`):**
  - `qa/hardening-test.js`, `qa/session-guard-test.js`, `qa/reconnect-policy-test.js`, `qa/chat-regression-test.js`.
- **Fallidas:** `0`.
- **Pendientes de validación real (`P0-9`):** Cloudflare Workers AI (`@cf/google/gemma-4-26b-a4b-it`) con `redactPersonalData: false` y `true`, WhatsApp Baileys, impresora USB física, compilación Xcode y dispositivos Android/iOS reales; `qa/websocket-test.js` y `qa/commercial-test.js` #4 (`ws` ausente).

## Comandos ejecutados

- `node --test qa/p0-8-r1-privacy-test.js` (antes del fix: `4 pass, 14 fail`)
- `node --test qa/p0-8-r1-privacy-test.js qa/runtime-v27-p0-test.js qa/tars-runtime-bridge-test.js qa/tars-sin-flujo-anterior-test.js qa/mixed-payment-test.js qa/tars-brain-test.js` (`85 pass, 0 fail`)
- `node --test qa/hardening-test.js qa/session-guard-test.js qa/reconnect-policy-test.js qa/chat-regression-test.js` (`15 pass, 0 fail`)

## Problemas pendientes

- Limitaciones inherentes de redacción local determinista documentadas (nombres totalmente sin contexto/etiqueta, referencias informales sin nomenclatura vial).
- Pendiente revisión del usuario y validación real (`P0-9`). No avanzar a P1.

## Próxima acción exacta

**Esperar revisión del usuario sobre `P0-8-R1` y el cierre de P0.** No iniciar P1 ni activar `redactPersonalData` por defecto hasta validar con Cloudflare Workers AI y WhatsApp real.
