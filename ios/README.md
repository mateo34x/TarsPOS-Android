# TARS POS iOS · candidato inicial

Cliente SwiftUI independiente para la API comercial de la compilación Android 148. No arranca Baileys ni accede directamente a la base de datos. La impresión permanece en Termux.

## Preparación del acceso

- Instala Tailscale en Android e iPhone, usa una tailnet privada y limita TCP/8766 al dispositivo/identidad autorizada.
- Verifica que el Android admita conexiones entrantes en su IP Tailscale. El servidor admite un solo host de escucha por proceso: enlazarlo a Tailscale puede dejar sin acceso a la APK Android configurada con 127.0.0.1. Reconfigura esa APK a la IP privada si también la usas.
- Desde Termux, crea una clave individual diferente de la del Android:
  `node "$HOME/TarsXWhatsapp/TarsPOS/access.js" crear "$HOME/TarsXWhatsapp/TarsPOS" iphone`
  Conserva la clave en privado y revócala si se pierde el teléfono.
- Detén el bot de forma ordenada antes de reiniciar el mismo servidor con las variables comerciales habituales y `TARS_API_HOST=100.x.x.x` (sustituir por la IP Tailscale del Android). No arranques dos procesos de WhatsApp.
- En iOS, Ajustes → Servidor privado: IP del Android y clave individual. El puerto es 8766. La clave se guarda en Keychain. La app inicia en TEST. No uses una IP ajena ni expongas el puerto a internet. HTTP viaja dentro del túnel; verifica Tailscale antes de conectar.

## Alcance

Panel, pedidos, solicitudes, cocina, historial, caja, Inbox, toma asistida, cotización, verificación de transferencia, comprobantes, cambios de productos y domicilio, menú configurable, negocio y emergencia. El servidor impone las restricciones de cada acción y conserva los datos.

La app actualiza en primer plano. No tiene todavía APNs, ejecución continua con pantalla bloqueada ni cola offline general. Los cargos de WhatsApp están disponibles desde Ajustes. Mantén activo el aviso de emergencia a un WhatsApp autorizado. Los comprobantes adicionales de cambios de domicilio se consultan en WhatsApp. Revisa el envío incierto antes de repetir una venta, mensaje o impresión.

## Construcción

GitHub Actions genera el proyecto Xcode con XcodeGen y compila para iphoneos arm64 sin firma. La IPA se debe firmar antes de instalar; SideStore puede intentar firmarla con el Apple ID del usuario. La instalación y el comportamiento real aún requieren prueba física. No se requiere cambiar la sesión WhatsApp ni instalar un servidor en el iPhone.

## Aceptación

Comprobar en un entorno controlado: conexión entre redes, revocación, separación TEST/REAL, una venta simulada, Inbox y toma de pedido, cotización, transferencia con verificación bancaria, cambios de domicilio, impresión y sincronización con Android. No probar cobros con clientes reales sin autorización.

## Documentación del candidato

- [Instalar, actualizar y revertir desde iPhone y Android](INSTALL-PHONES.md)
- [Matriz de paridad con Android](PARITY.md)
- [Configuración comercial](ACCESS-COMMERCIAL.md)
- [Aceptación física](RELEASE-CHECKLIST.md)
- [Arquitectura reutilizable y APNs](ARCHITECTURE.md)
