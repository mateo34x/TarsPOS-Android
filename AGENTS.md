# AGENTS.md — TARS POS (Protocolo de Continuidad y Migración a Runtime v27)

Este archivo contiene las instrucciones permanentes, arquitectura, restricciones y metodología obligatoria para cualquier agente de IA o desarrollador que trabaje en la migración de TARS POS hacia **Runtime v27** en la rama `migration/runtime-v27`.

> **Importante:** Este repositorio conserva además `CONTINUIDAD.md` (histórico de integración del 17 de diciembre de 2026). No debe eliminarse. El estado vivo de la migración a Runtime v27 se mantiene en la carpeta `continuidad/`.

---

## 1. Referencias de la migración

- **Repositorio:** `https://github.com/mateo34x/TarsPOS-Android`
- **Rama base protegida:** `feature/tars-brain` (NO modificar)
- **PR protegido:** PR #9 (`feature/tars-brain` → `integration/pos-termux-20261217`, NO fusionar ni modificar)
- **Commit base auditado:** `38d27d2a3daeb8df44836683862bd431e8f819df`
- **Rama autorizada de trabajo:** `migration/runtime-v27`
- **Documentos de continuidad:**
  - `continuidad/AUDITORIA.md` — Informe completo de la auditoría original (48 funcionalidades, 23 hallazgos).
  - `continuidad/ESTADO-ACTUAL.md` — Estado real, último checkpoint, archivos tocados y próxima acción exacta.
  - `continuidad/PLAN-MIGRACION.md` — Plan ordenado por fases P0, P1, P2 y P3.
  - `continuidad/RESULTADOS-QA.md` — Comandos ejecutados y resultados exactos (separando pruebas simuladas de validaciones reales).
  - `continuidad/PENDIENTES.md` — Backlog priorizado y siguiente acción concreta.
  - `continuidad/DECISIONES.md` — Decisiones técnicas y su justificación.

## 2. Qué leer al iniciar una nueva sesión

Antes de editar cualquier archivo, todo agente debe:
1. Ejecutar `git status`, `git branch --show-current`, `git log -n 5 --oneline`.
2. Confirmar que está en `migration/runtime-v27` (nunca trabajar ni hacer push a `feature/tars-brain`).
3. Leer `continuidad/ESTADO-ACTUAL.md`, `continuidad/PENDIENTES.md` y `continuidad/RESULTADOS-QA.md`.
4. Consultar la tarea exacta en `continuidad/PLAN-MIGRACION.md` y su evidencia en `continuidad/AUDITORIA.md`.
5. Revisar `continuidad/DECISIONES.md` para no contradecir decisiones ya tomadas.

## 3. Arquitectura actual (resumen)

- **Motor objetivo (único conversacional):** Runtime v27 cuando `TARS_ENGINE=runtime`.
  - `server/commercial/rt-runtime.js` — Orquestador de turnos, `sweep()`, recordatorios (5 min), reanudación (10 min), circuit breaker, `staffTakeover`/`staffRelease`, `notify`.
  - `server/commercial/rt-domain-pos.js` — Dominio POS, herramientas, estados de borrador/pedido, `onLocation`, `onProof`, `staffQuote`, `staffTake`, `modify_order`, domicilio compartido (`joinedWith`).
  - `server/commercial/rt-schema.js` — Esquemas del runtime.
  - `server/commercial/rt-store.js` — Persistencia atómica (`data-pos/runtime-state.json`).
  - `server/commercial/rt-agent.js` — Agente y prompt de herramientas del runtime.
  - `server/commercial/tars-runtime-bridge.js` — Puente entre `commercial.js` y Runtime v27 (`turn`, `pump`, `syncOrders`, `runtimeToPos`, `staffQuote`, `staffTake`, `syncQuoteStub`, `adopt`, `repairLegacy`, `start`).
- **Servidor POS y API:**
  - `server/commercial/commercial.js` — Núcleo de pedidos, Inbox, `humanChats`, `changeHuman`, `finishHuman`, `settleShared`, `appAction`, `inboxAction`, `groupHandle`, `tick`.
  - `server/commercial/smart-orders.js` — Transiciones operativas (`transition`, `activeOrders`, `card`).
  - `server/commercial/intelligence.js` — Cliente Cloudflare Workers AI, `redactNaturalText`, `runtimeDecide`, routers legacy.
  - `server/commercial/whatsapp-menu.js` — Configuración de `welcome`, `farewell`, `menuMode`, `menuText`, `transferInfo`, imagen.
  - `server/commercial/app-api.js` — Endpoints REST y WebSocket (`/api/inbox/ws`).
- **Apps clientes:**
  - Android: `app/src/main/java/com/tars/pos/` (`MainActivity.java`, `BusinessSettingsPage.java`).
  - iOS: `ios/Sources/` (`TARSApp.swift`, `BusinessSettings.swift`).
- **Pruebas relevantes:**
  - `server/qa/tars-runtime-bridge-test.js` — Suite principal del puente (modelo simulado).
  - `server/qa/tars-sin-flujo-anterior-test.js` — Guardia contra flujo anterior (con puntos ciegos documentados en auditoría; no depender solo de ella).
  - `server/qa/runtime-v27-p0-test.js` — Suite permanente de regresión reconstruida para hallazgos P0 (pruebas simuladas/locales).

## 4. Metodología obligatoria por tarea

No esperar a terminar una fase completa para guardar el trabajo. Por cada tarea pequeña e independiente:
1. Identificar el problema exacto y los archivos afectados.
2. Crear una prueba permanente que reproduzca el problema (comprobar que falla antes del fix).
3. Guardar la prueba y documentar el estado en `continuidad/`.
4. Implementar la corrección mínima y limpia respetando el motor único (Runtime v27).
5. Ejecutar las pruebas correspondientes (nuevas y existentes afectadas).
6. Actualizar los archivos en `continuidad/` con todos los campos obligatorios del checkpoint.
7. Crear un commit descriptivo (prefijo `test:`, `fix:`, `docs:`, `chore:`). Si una tarea queda incompleta, marcarla claramente como `WIP` en commit y en `continuidad/ESTADO-ACTUAL.md`.
8. Publicar en `origin migration/runtime-v27` (sin `--force`).
9. Verificar con `git ls-remote origin migration/runtime-v27` o `gh api` que el commit existe realmente en GitHub.

### Campos obligatorios en cada punto de control (`continuidad/ESTADO-ACTUAL.md`)
- Fecha y hora (UTC)
- Rama y commit de referencia
- Fase actual
- Tarea actual
- Archivos modificados
- Correcciones realizadas
- Pruebas aprobadas y fallidas
- Comandos ejecutados
- Problemas pendientes
- Próxima acción exacta
- Estado: `terminado` | `en progreso` | `bloqueado` | `pendiente de validación real`

## 5. Restricciones permanentes

- **Solo publicar en `migration/runtime-v27`.**
- **Prohibido modificar `feature/tars-brain`.**
- **Prohibido fusionar PR #9 o cualquier otra rama.**
- **Prohibido usar `force push` o reescribir el historial.**
- **Prohibido desplegar** (Cloudflare Workers, producción, dispositivos cliente).
- **Prohibido generar costos adicionales** o disparar workflows no autorizados.
- **Prohibido publicar credenciales, tokens, claves piloto, sesiones de WhatsApp (`baileys_auth*`), o bases de datos (`data-pos/`).**
- **No eliminar todavía el motor conversacional anterior** (fase P3, solo tras completar P0–P2 y validar en real).
- **No introducir motores conversacionales paralelos ni desactivar funcionalidades** para evitar corregirlas.
- **No modificar pruebas para ocultar errores.**
- **No confundir pruebas simuladas (mocks) con validaciones reales** (Cloudflare Workers AI, WhatsApp Baileys, impresora USB física, Android/iOS físicos, compilación Xcode).
- **No avanzar a P1 hasta completar P0 y entregar sus resultados para revisión.**
- Si un push a GitHub falla, generar inmediatamente un parche acumulativo, conservar las pruebas nuevas y un archivo de continuidad descargable, e informar del bloqueo antes de acumular más cambios.

## 6. Workflows de GitHub Actions verificados

Verificados el 2026-12-25 en `.github/workflows/*.yml`:
- Ningún workflow tiene trigger `pull_request`.
- Ningún workflow escucha `push` en `migration/runtime-v27` ni `migration/*`.
- Todos los `on.push.branches` apuntan explícitamente a otras ramas (`pos-autonomous-agent-lab`, `installer-v100`, `central-cloud-free`, `integration/pos-termux-20261217`, etc.).
- Por tanto, publicar en `migration/runtime-v27` no dispara compilaciones, despliegues ni costos de Actions. No modificar `.github/workflows/` para no introducir ejecuciones accidentales.
