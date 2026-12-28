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

## Segunda etapa — fotografías centralizadas

Se sustituye el prototipo local: la fuente de verdad de las fotos es el servidor.
El endpoint GET autenticado `/api/catalog-photo?mode=real&index=...&id=...` devuelve
`{mime,data}` (Base64) como el comprobante existente. El dashboard entrega
`catalogPhotoSupport` y referencias SHA-256 por slot activo, no imágenes grandes.
La operación `catalog` existente acepta `photo` opcional: omitido conserva, Base64
JPEG/PNG cambia, null quita. Se mantiene la revisión optimista y los slots históricos.
Los archivos se guardan atómicamente con permisos privados en `data-pos/catalog-photos`
y la referencia se confirma con el catálogo en `orders.json`. El validador de
imágenes del menú evita tipos inválidos; límite 1 MiB por foto. No se modifican
los comprobantes, el motor, los prompts, el puente, la privacidad ni las sesiones.

Android comprime y carga las fotos por el mismo transporte autenticado de los
comprobantes, mantiene únicamente miniaturas en caché de memoria y utiliza
temporales para selección de fotos. Con servidores anteriores, el catálogo sigue
operando sin habilitar la edición de fotos. La API es utilizable por iOS; su vista
nativa no se modifica en esta rama. Las fotos no se envían automáticamente a WhatsApp.
La actualización del servidor (solo cuando el usuario la autorice) debe conservar
todo `data-pos`, incluido el nuevo subdirectorio. Las fotos históricas se conservan
en disco; no hay eliminación física automática.

QA: `node --test server/qa/tars-runtime-bridge-test.js server/qa/tars-sin-flujo-anterior-test.js server/qa/runtime-v27-p0-test.js server/qa/mixed-payment-test.js server/commercial/catalog-isolation-test.cjs server/commercial/catalog-photo-test.cjs app/qa/lab04-contract-test.cjs`: **56/56**.
Las dos pruebas HTTP nuevas cubren dos credenciales, persistencia tras reiniciar,
edición normal preservando foto, sustitución, retirar foto, revisión obsoleta,
rechazo de imágenes inválidas/grandes, aislamiento y revocación.
No se modificaron las pruebas de Runtime ni los comprobantes. La prueba estática
de fotografía del prototipo anterior se actualizó expresamente al contrato remoto.
El APK requiere compilación y QA Android antes de instalarlo en un dispositivo.

### Confirmación de compilación y QA (28/12/2026)

- Commit compilado: `bbefdd2a1d8d5b622afeb9dc518e8f744175e5d4`.
- Workflow existente Build Android APK #497: https://github.com/mateo34x/TarsPOS-Android/actions/runs/52404124963
- Job APK: éxito, 21/21 pasos. Servidor, instalador, impresora, Gradle,
  verificación de metadatos/firma y subida de artefactos pasaron.
- Suite general local: `npm test --prefix server` (usando ws 8.23.2 ya instalado,
  versión exacta de package-lock): seis comprobaciones iniciales y 205/205 tests.
- Android: 22/22 unit tests; lint 0 errores, 83 advertencias (no se ocultan).
- APK debug verificado: 7 437 466 bytes, SHA-256
  `71d703e15b75c977db51bb581a220a64b5decfa62a0c84a7597b6200ccbfdccd`.
- Artefactos: APK ID 18094753167; informes ID 18094943029; ambos hashes
  de los ZIP coinciden con GitHub. La firma se verificó en CI.
- Estado: compilación y QA automatizada aprobadas. Pendiente prueba en Android
  físico por Wi-Fi y acceso remoto, con servidor de pruebas de esta misma rama.
  No se desplegó, fusionó, reinició ni actualizó el servidor del usuario.
