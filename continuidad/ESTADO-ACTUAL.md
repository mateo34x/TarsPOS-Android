# Estado Actual — Migración TARS POS a Runtime v27

## Último punto de control

- **Fecha y hora:** 2026-12-25 23:55 UTC
- **Rama actual:** `migration/runtime-v27`
- **Commit base de referencia:** `38d27d2a3daeb8df44836683862bd431e8f819df` (`feature/tars-brain`, PR #9 intacto)
- **Fase actual:** Preparación / Sistema de continuidad (antes de iniciar P0)
- **Tarea actual:** `INIT-1` — Verificación de repositorio/workflows, creación de rama `migration/runtime-v27` y publicación inicial del sistema de continuidad.
- **Estado:** `terminado` (pendiente de iniciar `P0-1`)

## Archivos modificados en este punto de control

- `AGENTS.md` (nuevo)
- `continuidad/AUDITORIA.md` (copia íntegra del informe original `auditoria_migracion_runtime_v27.md`)
- `continuidad/ESTADO-ACTUAL.md` (nuevo)
- `continuidad/PLAN-MIGRACION.md` (nuevo)
- `continuidad/RESULTADOS-QA.md` (nuevo)
- `continuidad/PENDIENTES.md` (nuevo)
- `continuidad/DECISIONES.md` (nuevo)

## Verificaciones y correcciones realizadas

- Verificado repositorio limpio en `feature/tars-brain` en commit `38d27d2a3daeb8df44836683862bd431e8f819df`.
- Verificado PR #9 abierto (`feature/tars-brain` → `integration/pos-termux-20261217`), intacto.
- Verificados los 11 workflows en `.github/workflows/`: ninguno dispara en `migration/runtime-v27` ni en `pull_request`. No hay auto-despliegues en esta rama.
- Verificado que `migration/runtime-v27` no existía en local ni en `origin`; creada desde `38d27d2a3daeb8df44836683862bd431e8f819df`.
- Verificado que las pruebas temporales de la auditoría (`audit-runtime-gaps*`) no están presentes en el repositorio; se reconstruirán como pruebas permanentes en `server/qa/runtime-v27-p0-test.js`.
- Ningún código funcional modificado todavía.
- Ejecutada línea base de pruebas runtime existentes (ver `continuidad/RESULTADOS-QA.md`).

## Pruebas aprobadas y fallidas (última ejecución)

- **Aprobadas (simuladas/locales):** `34 / 34` (`qa/tars-runtime-bridge-test.js`: 26/26, `qa/tars-sin-flujo-anterior-test.js`: 5/5, `qa/mixed-payment-test.js`: 3/3).
- **Fallidas:** `0` en la línea base ejecutada.
- **No ejecutadas / pendientes de entorno o validación real:** `qa/websocket-test.js` y `qa/commercial-test.js` #4 (requieren `ws` instalado); toda validación con Cloudflare Workers AI real, Baileys real, impresora USB física, Android/iOS reales y compilación Xcode.

## Comandos ejecutados

- `git status && git branch -a && git log -n 5 --oneline && git remote -v`
- `gh auth status && gh api repos/mateo34x/TarsPOS-Android/branches && gh pr view 9 ...`
- `rg -n "on:|pull_request|branches:" .github/workflows/`
- `git checkout -b migration/runtime-v27 38d27d2a3daeb8df44836683862bd431e8f819df`
- `node --test qa/tars-runtime-bridge-test.js qa/tars-sin-flujo-anterior-test.js qa/mixed-payment-test.js` (en `server/`, Node `v22.23.5`)

## Problemas pendientes

- Todos los hallazgos de P0 están abiertos (`P0-1` a `P0-9`).
- No hay entorno macOS/Xcode ni servicios reales (Cloudflare/Baileys/USB) disponibles en este VM.

## Próxima acción exacta

Iniciar tarea **`P0-1` (`GAP 1` — `transferInfo` en `need_proof` para transferencia y mixto)**:
1. Inspeccionar `server/commercial/rt-domain-pos.js`, `server/commercial/tars-runtime-bridge.js` y `server/commercial/whatsapp-menu.js`.
2. Crear `server/qa/runtime-v27-p0-test.js` con prueba que reproduzca la ausencia de `transferInfo()` al pedir comprobante (borrador nuevo y `payChange`, tanto `transfer` como `mixed`).
3. Confirmar fallo antes del fix, implementar inyección de `transferInfo`, re-ejecutar pruebas, actualizar `continuidad/`, hacer commit y push a `migration/runtime-v27`.

## Resumen de avance P0

| ID | Hallazgo | Estado |
| --- | --- | --- |
| P0-1 | GAP 1: `transferInfo()` en `need_proof` (`transfer`/`mixed`, borrador y `payChange`) | pendiente |
| P0-2 | GAP 3b: `cash → transfer/mixed` (`stage='verify_transfer'`, `!pospago` mixto) | pendiente |
| P0-3 | GAP 7: Inbox huérfano tras `claim` + `draftQuote` | pendiente |
| P0-4 | GAP 6 / GAP 20: Sincronía RT↔POS de domicilio compartido y exclusión de `settleShared` | pendiente |
| P0-5 | GAP 15: Arranque de `sweep()`, `start()`, `repairLegacy()` al iniciar / `pump()` + atomicidad `db.next` | pendiente |
| P0-6 | GAP 8: Sincronía `!poshumano`/`!posretomar`/`changeHuman`/`finishHuman` ↔ `staffTakeover`/`staffRelease` | pendiente |
| P0-7 | GAP 17 / Paridad iOS: UI `verify_transfer`/`proof` y `quote` en `OrderDetail` + visibilidad Inbox | pendiente |
| P0-8 | GAP 23: Cumplimiento de `redactPersonalData` en `intelligence.runtimeDecide()` | pendiente |
| P0-9 | Validación real (Cloudflare AI, Baileys, USB, Android/iOS físicos, Xcode) | pendiente de validación real |
