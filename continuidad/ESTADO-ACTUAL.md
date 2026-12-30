# Estado Actual — Migración TARS POS a Runtime v27

## Último punto de control — 2026-12-29 (Colombia): Lab 06 aprobado

- Rama `integration/android-lab04-real`, base remota `8b537b570807ef33074a995656a275d9c468adc0` (reversión previa a aprobación); Android 1.0.18 (49). La propuesta Lab 06 v1.2 está aprobada por el usuario.
- Tarea: trasladar el Dashboard personalizado a vistas Android nativas. Total centrado de 50 sp en #F0E7DA, subtotales #E1D8E7, iconos originales, formato uniforme de hasta tres pedidos activos. Se omite el encabezado de operación con opacidad 0 y se ocultan indicadores en Inicio autenticado; permanecen en las demás vistas. Accesos administrativos disponibles en Pedidos/Ajustes, venta en Caja.
- Archivos: `MainActivity.java`, `app/build.gradle`, dos pruebas de `app/qa`, `server/commercial/read-model.js` y documentos de continuidad. API solo agrega proyección de lectura recentOrders; no modifica persistencia, conversaciones, herramientas ni transición de pedidos. Motor Runtime v27, Lab04/05 y privacidad intactos.
- QA local: 124/124 pruebas, 0 fallos; las 3 pruebas nuevas de diseño fallaban antes. Integridad del upgrade OK con datos sintéticos. `node --check` y `git diff --check` OK. Pendiente de compilación Android y validación física de UI/WhatsApp. Publicación bloqueada por autorización de GitHub; se conserva parche local.
- Próxima acción: ejecutar workflow Android autorizado, entregar APK; usuario actualiza servidor con respaldo y prueba Inicio. No desplegar ni fusionar.

## Punto de control anterior — 2026-12-29 (Colombia): integración Lab 04/05

- Rama `integration/android-lab04-real`, base `af43d1b79a87cb1878d105019301e3bed6f4d411`, correcciones Runtime v27 de `8a0d78579ec39fab78c878b417e198f2b41d957a` portadas sin fusiones.
- Código modificado exclusivamente: `server/commercial/rt-domain-pos.js` y `rt-runtime.js`; mismos hashes que en la rama de migración. Documentación de continuidad actualizada. Apps y servidor de cobros QR/catálogo intactos.
- Estado: terminado en QA local. 118/118 pruebas combinadas, 4/4 adicionales de arranque y reanudación; integridad de respaldo OK. Detalles en `RESULTADOS-QA.md`.
- Próximo paso: usuario puede actualizar vía `server/installer/upgrade.sh` conservando la sesión y datos; comprobar configuración y probar WhatsApp/modelo y caja en dispositivo real. Android 1.0.16 no requiere recompilar. Privacidad sigue desactivada por defecto. No desplegar ni avanzar P1.

## Punto de control de migración — 2026-12-29 (Colombia)

- Rama: `migration/runtime-v27`, base publicada `d8a591edff889423c0f86ada1ad6c884ee868106` (cliente recurrente).
- Tarea: aplicar exclusivamente `TARS-Runtime-migration-correcciones-28dic-sobre-recurrente.patch` (cambio de pago, ubicación, nombres de productos, dirección, recogida, avisos y reutilización de teléfono).
- Estado: parche aplicado sin conflictos; sintaxis correcta; 47/47 pruebas solicitadas y 109/109 en batería ampliada, sin editar pruebas. Detalle en `continuidad/RESULTADOS-QA.md`.
- Pendiente: ejecutar las siete pruebas opcionales cuando se disponga de su archivo, validar con modelo/WhatsApp reales y continuar P0-9 según aprobación. La detección de tamaño depende del catálogo; «yo paso» y «queda en» dependen de la instrucción al modelo.
- Sin cambios de configuración de privacidad, apps ni otras ramas. No fusionar ni desplegar; P1 no iniciada.

## Punto de control anterior — P0-8-R2

- **Fecha y hora:** 2026-12-26 02:13 UTC
- **Rama actual:** `migration/runtime-v27`
- **Commit base de referencia:** `83c22416b3e2de481ceaf88eaa092b5be0ece608` (P0-8-R1; base auditada `38d27d2a3daeb8df44836683862bd431e8f819df`)
- **Fase actual:** P0 — bloqueantes de operación, dinero, consistencia y privacidad.
- **Tarea actual:** `P0-8-R2` — corregir la distribución del módulo de privacidad y evitar coincidencias parciales de valores personales conocidos.
- **Estado:** `terminado` en QA local; `P0-7` y `P0-9` pendientes de validación real. Privacidad sigue desactivada por defecto. No iniciar P1.

## Archivos modificados

- `server/commercial/pii-redactor.js`
- `server/installer/install.sh`, `server/installer/upgrade.sh`
- `server/termux/build-package.sh` (overlay histórico; cierre de dependencias locales)
- `server/qa/p0-8-r2-privacy-test.js` (nueva suite; no se modificaron pruebas anteriores)
- `server/ACTUALIZACION-TARS-RUNTIME.md`
- `continuidad/ESTADO-ACTUAL.md`, `continuidad/RESULTADOS-QA.md`, `continuidad/PENDIENTES.md`, `continuidad/PLAN-MIGRACION.md`, `continuidad/DECISIONES.md`

## Correcciones y verificación

- Se contrastó el ZIP del commit base con el árbol Git remoto completo: SHA del árbol `acc63f80a0609219f04dd1aaaca5ddb770b0cde6`, coincidencia exacta. Se comprobó el HEAD remoto antes de editar.
- Ambos instaladores omitían `pii-redactor.js` y no podían cargar `intelligence.js` aunque la opción de redacción estuviera apagada. Se agregó el módulo a sus listas de copia; el empaquetador histórico de overlay omitía además otras dependencias de `commercial.js`, por lo que se completó su lista de módulos comerciales locales.
- Los valores conocidos se comparan completos con límites Unicode (letras, marcas, números, guiones bajos), insensibilidad a mayúsculas y normalización NFC. Ejemplo: “Quiero una banana para mañana, Ana.” produce “Quiero una banana para mañana, [nombre_1].” con privacidad activa. El valor original se conserva en memoria para restauración local.
- No se cambió `intelligence.js`, ninguna herramienta ni lógica conversacional, las apps, la configuración por defecto, los workflows, `feature/tars-brain` ni PR #9.
- Se ejecutaron los scripts reales de preparación y actualización en carpetas temporales, con datos/sesión falsos y dependencias externas npm/supervisor simulados; se ejecutó `runtime.cjs --check` real y se cargaron módulos del árbol instalado. En upgrade se comprobó igualdad byte a byte de negocio, pedidos y credenciales sintéticas; no es una actualización en Termux físico.

## Pruebas y comandos

Desde la raíz del repositorio, Node.js v24.24.0:

- `node --test server/qa/p0-8-r2-privacy-test.js`: antes 1/9, 8 fallos reproducidos; después **9/9**.
- `node --test server/qa/{p0-8-r1-privacy-test.js,runtime-v27-p0-test.js,tars-runtime-bridge-test.js,tars-sin-flujo-anterior-test.js,mixed-payment-test.js,tars-brain-test.js,hardening-test.js,session-guard-test.js,reconnect-policy-test.js,chat-regression-test.js}`: **100/100**.
- `node --test server/commercial/intelligence-test.cjs server/qa/autonomous-contract-test.cjs server/qa/installer-resume-test.cjs`: **64/64**.
- `node --test server/qa/commercial-test.js server/qa/websocket-test.js`: **174/176**, dos fallos conocidos por dependencia `ws` ausente, no se alteraron pruebas ni lockfiles.
- `node --check` sobre los dos JS nuevos/modificados, `bash -n` sobre los tres scripts modificados y `git diff --check`: aprobados.
- Total posterior al fix: **347 aprobadas / 349 ejecutadas; 2 fallidas por falta de ws**.

## Problemas pendientes y próxima acción

- La redacción local es heurística, no anonimización garantizada. Nombre nuevo sin etiqueta ni contexto (p. ej. “Laura Gomez”), variantes sin tilde cuando el nombre conocido tiene tilde, direcciones informales y homónimos comerciales siguen siendo limitaciones. No activar por defecto.
- P0-9: validar con Cloudflare Workers AI y WhatsApp reales, privacidad apagada primero y luego activada en escenario ficticio controlado; validar dispositivos Android/iOS, Xcode, impresora USB y Termux real. Resolver dependencia `ws` para repetir las dos pruebas pendientes.
- **Esperar aprobación del usuario sobre P0-8-R2 y decidir validación real. No avanzar a P1, fusionar ni desplegar.**
