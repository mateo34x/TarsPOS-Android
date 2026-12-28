# Android Lab 04 — integración funcional aislada

- Rama: `integration/android-lab04-real`
- Base exacta Runtime v27: `d8a591edff889423c0f86ada1ad6c884ee868106`
- Origen visual aprobado: `f35accfcdbf84ef88bd0f5134ffdf10fed1b19fc` (Lab 04)
- Estado: código integrado, QA local aprobada; **pendiente de compilación Android y validación en dispositivo**.
- Alcance: solo `app/`. No se modificó `server/`, iOS, workflows, Central, continuidad, instalador, privacidad, datos ni sesiones de WhatsApp.

## Contratos operativos conservados

Inicio, navegación, filtros de pedidos, tarjetas, caja, ventas y ajustes usan datos reales. Las acciones originales de pedidos (incluida verificación de transferencia y cotización), registro de venta, Inbox, recuperación del supervisor y conectividad quedaron idénticas a la base. Se conserva `ServerEndpoint.transport(session.key)`, autorización y validación de sesión y revisión.

La vista Productos usa el catálogo real del dashboard y las operaciones autenticadas add/edit/delete con revisión. El servidor aplica su modelo de slots inmutables: edit agrega una versión y delete retira, sin renumerar ni cambiar precios de ventas anteriores. La foto opcional queda en almacenamiento privado local (no se sincroniza a otros dispositivos ni WhatsApp: no existe ese contrato en Runtime v27). La identidad de foto se aísla por credencial/servidor, slot, nombre y precio.

No se incorporan fixtures ni operaciones simuladas del Lab. Se conserva el menú de ajustes, cambio de entorno, permisos y guía de instalación existente. No se requiere actualizar el servidor para esta interfaz; **no ejecutar los comandos de instalación/actualización incluidos en la guía para probar esta rama**, porque la guía base apunta a su versión fija anterior.

## QA ejecutada localmente

- `node --test server/qa/tars-runtime-bridge-test.js server/qa/tars-sin-flujo-anterior-test.js server/qa/runtime-v27-p0-test.js`: 47/47.
- `node --test server/qa/mixed-payment-test.js`: 3/3.
- `node --test server/commercial/catalog-isolation-test.cjs`: 1/1.
- `node --test app/qa/lab04-contract-test.cjs`: 3/3 (contratos de fuente y dominio, no pruebas instrumentadas).
- `git diff --check`: limpio.
- Comparación exacta de métodos operativos críticos y referencias a drawable/font: aprobada.
- `git diff --exit-code HEAD -- server ios .github central continuidad`: sin diferencias contra la base.
- Java/Gradle/Android SDK no instalados aquí. Tests JUnit nuevos, lint, compilación, instalación, flujos UI y WhatsApp real pendientes.

## Siguiente paso (sin desplegar ni fusionar)

Ejecutar workflow existente Build Android APK en esta rama solo con autorización y minutos incluidos; verificar APK, unit tests y lint. En un Android de QA conectado a Runtime v27, preferiblemente usando una instancia/base de datos de prueba:

1. Arranque, conexión local/HTTPS, cambio de entorno, indicador WhatsApp, navegación y retorno.
2. Inicio: cantidades y totales coinciden con servidor.
3. Catálogo: crear, editar y retirar producto de prueba; verificar el mismo dato en Caja y catálogo de otra sesión. Foto solo en el dispositivo. Comprobar revisión obsoleta y errores de red. No probar cambios de catálogo sobre un negocio real: son globales.
4. Pedidos: filtros, detalles, comprobar transferencia, cotización manual, tomar solicitud, Inbox, preparación y entrega.
5. Caja: cantidades, total, efectivo, transferencia con comprobante y pago mixto; comprobar recibos e historial.
6. Ajustes: abrir cada opción, confirmar que los controles no son una demo; verificar conectividad, notificaciones, impresora y configuración de negocio.
7. Repetir en pantalla pequeña y con tamaño de fuente ampliado. No aprobar la integración hasta validar físicamente y comprobar que no hay regresiones.
