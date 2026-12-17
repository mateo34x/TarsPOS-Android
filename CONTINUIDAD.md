# TARS POS · 17 de diciembre de 2026

Rama integration/pos-termux-20261217. Base 3ffa40b4f4e7be49a792b6da8c0d8f1435c9b5df. Candidato de integración. No instalar en negocios activos.

El actualizador server/installer/upgrade.sh requiere el repositorio completo. Prepara dependencias con npm ci y el archivo de bloqueo, prueba una configuración desechable y comprueba el respaldo contra los archivos originales. Si falla el arranque intenta recuperar código y dependencias sin sobrescribir los datos comerciales. Enter permite omitir la IP privada si no se detecta Wi-Fi.

## Evidencia local

- Node 24.24.0 en Linux. 101 pruebas superadas con node --test server/installer/*test.cjs server/qa/installer-resume-test.cjs server/qa/autonomous-contract-test.cjs server/commercial/*test.cjs central/cloudflare/*test.mjs
- bash server/installer/upgrade-test.sh con supervisor simulado y datos sintéticos. npm, carga de Baileys y prevalidación SQLite reales en la preparación.
- bash server/installer/upgrade-integrity-test.sh verifica rechazo de respaldo divergente y entrada IPv4.
- bash server/qa/runtime-smoke.sh ejecuta dos arranques reales del proceso, supervisor HTTP y rechazo de clave ajena. Sin WhatsApp vinculado. PET prepara archivos de prueba sin ejecutar su asistente interactivo.

## Límites

El respaldo del directorio de ejecución excluye node_modules y bloqueos. El archivo privado adicional incluye la configuración existente del agente del producto, la configuración compartida de Intelligence y, para POS, el certificado, la clave TLS y el token de túnel cuando existen. PET conserva TLS y túnel en su propio directorio. No compartir los respaldos ni restaurarlos sobre otro negocio. No se probó corte eléctrico durante el intercambio, Termux:Boot, impresora, WhatsApp real, dos operadores ni una instalación de cliente. No se autorizó despliegue. Faltan validación móvil, integración visual y compilaciones finales. Consultar el historial de esta rama para identificar el commit exacto.

## Transporte móvil

Se agregó el canal WSS con TLS interior, desactivado por defecto. Ver central/MOBILE.md. El Worker local con SQLite y los procesos reales devolvieron 401, 200 y 200. Falta validación nativa y física.

## Preparación sin Wi-Fi

El asistente distingue automática, local y remota. La opción remota prepara la identidad sin IPv4, sin abrir puertos ni activar el Worker. La opción automática mantiene el flujo local existente. La selección automática de transporte en el cliente sigue pendiente.

Última ejecución en Linux con Node 24.24.0, 107 pruebas Node incluyendo Central, transporte, instalación y contratos. npm test --prefix server completó sus verificaciones y 157 pruebas comerciales. Se superaron las pruebas de reinicio del proceso, supervisor simulado, omisión de IPv4 y preparación repetida de identidad. No sumar como casos únicos entre productos. Los archivos de prueba se crearon en directorios temporales.

La prueba de interrupción corta el TCP del agente durante dos segundos. POS y PET recuperaron acceso sin cambiar la clave local ni la vinculación. Simulación en Linux, sin cambio de operador físico.

Los asistentes Android e iOS y el recurso de Wi-Fi apuntan a f5af4b22e075acdbf8d89f0e5a97070c191b0b7e. Ver GUIA-TERMUX.md. Las órdenes de reanudación se probaron con un repositorio temporal.

## TARS POS · conexión por datos móviles

[GitHub Actions 50113464007](https://github.com/mateo34x/TarsPOS-Android/actions/runs/50113464007) · commit `bd102697fa1ed76f7ad0d9a429f843acad694b17`. Android e iOS completados con éxito.

La descarga de OkHttp devolvió HTTP 429 en Maven Central. El reintento exclusivo de Android completó la compilación y las pruebas sin modificar el código.

### TARS-POS-mobile-debug.apk

- Versión 1.0.14, compilación 45, 7,414,343 bytes.
- Identificador `com.tars.pos.installer`. Mínimo Android API 23.
- SHA-256 `690c2aad74fb1b2ed79644e66f8d5613520ffc7336753569401f4d8e4955f327`.

### TARS-POS-mobile-unsigned.ipa

- Versión 1.0.14, compilación 33, 827,623 bytes.
- Identificador `com.tars.pos.ios.installer`. Mínimo iOS 16.0.
- SHA-256 `a5cfbe5b1c2154135e573288ebf64dd4d4c9aa5d549e8bb95cb76ab8ba43203b`.

Se verificaron los SHA-256 de los archivos descargados, el contenido ZIP y los metadatos de cada paquete. La validación local utilizó un Worker aislado en workerd, un agente saliente y un servidor con datos sintéticos. El cliente Java comprobó el rechazo de una huella incorrecta y el acceso HTTP 200 con la correcta. Se ejecutaron las pruebas de perfiles Swift y el proyecto se compiló en Xcode. Quedan pendientes el despliegue de QA y las pruebas físicas entre operadores. La conmutación entre los perfiles local y móvil es manual.

[Procedimiento de prueba aislada](central/QA-MOVIL.md).
