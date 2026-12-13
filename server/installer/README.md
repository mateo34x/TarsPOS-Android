# TARS POS Installer 1.0.0 — instalación guiada (candidato 2)
Solo Android limpio. iOS es cliente, no servidor. No copia ventas, sesiones, productos ni credenciales. Catálogo inicial vacío. Android e iOS permiten crear, editar y retirar productos en Ajustes → Productos; se conserva la versión histórica de nombre/precio por pedido. Máximo 100 activos y 512 versiones de producto. El bot reconoce nombres de catálogo en texto; verificar nombres y variantes antes de producción. El catálogo es compartido incluso en modo Pruebas, las ventas TEST y REAL permanecen separadas.

Instala Termux y Termux:API de la misma distribución, y opcional Termux:Boot. Abre las apps y quita restricciones de batería. **Un solo comando** en Termux:
```bash
pkg install git -y && git clone --branch installer-v100 --single-branch https://github.com/mateo34x/TarsPOS-Android.git ~/TARS-Installer && bash ~/TARS-Installer/server/installer/install.sh all
```
Si ya tienes el checkout y solo una preparación vacía sin vincular:
```bash
git -C ~/TARS-Installer pull --ff-only origin installer-v100 && bash ~/TARS-Installer/server/installer/install.sh all
```
El asistente instala dependencias, solicita nombre/dirección/número internacional, crea base vacía, solicita código de WhatsApp, compila controlador USB, instala e inicia supervisor, comprueba API y genera clave local. Si encuentra preparación antigua sin sesión ni pedidos pregunta si puede apartarla; no borra datos. Si se interrumpe, repite el comando all sin volver a vincular una sesión registrada. La APK tiene botón de preparación. El código WhatsApp debe autorizarse en Dispositivos vinculados. No enviar claves ni tokens al chat. El bot nace desactivado: añade productos, configura menú/pagos y valida antes de activar.

## iOS y Cloudflare
El asistente permite configurar TLS/túnel si ya tienes token, ruta privada y políticas autorizadas en Cloudflare. Sigue ios/PRIVATE-CLOUDFLARE.md: ruta /32, identidad autorizada TCP/8766, Split Include, WARP iPhone, no abrir puertos WAN. El token se introduce localmente oculto. Instala IPA mediante SideStore, Ajustes → Instalador, URL HTTPS, huella del certificado y clave individual. Verifica otra red y acceso no autorizado; el puente escucha en LAN y no es firewall. Si no tienes Cloudflare listo, puedes omitir esta parte y ejecutar all después.

## Operación y límites
`install.sh start|stop|status|backup`; backup detiene servidor y guarda datos sensibles, no incluye TLS/token externos. Arranque con Termux:Boot opcional, validar físicamente. Controlador USB Printer Class 7 bulk OUT; algunos modelos requieren controlador diferente. Concede permisos y comprueba impresión; transferencia USB no confirma papel. No instala aplicaciones Android/iOS silenciosamente ni crea una cuenta Cloudflare por ti. No incluye funciones sticker. La APK/IPA y WhatsApp, impresora y túnel requieren validación física. No modificar production-v100 ni ios-v100.

## R3: actualizar R2 sin borrar datos
```bash
git -C ~/TARS-Installer pull --ff-only origin installer-v100 && bash ~/TARS-Installer/server/installer/install.sh upgrade
``
El supervisor escucha solo en loopback 8766 y reenvía al bot interno 8768. La ruta Cloudflare privada /32 TCP 8766 y certificado no cambian. Los botones están autenticados con la misma clave individual de administrador. No ejecutan texto arbitrario. El supervisor permanece activo cuando el POS se detiene; si Termux, Android o WARP/túnel dejan de funcionar, iOS no puede arrancarlo. Arranque automático requiere Termux:Boot y permisos de batería. Vincular solo si no hay sesión registrada; no se borra una sesión existente. Registros muestran eventos sanitizados del supervisor, no el log crudo de WhatsApp. Respaldo privado permanece en Android. El modo de impresión existente se conserva (automático por defecto en R2); en Ajustes elige Sin impresora para permitir cambios de pedidos en efectivo sin impresión confirmada. Nuevas instalaciones nacen sin impresora. Menú permite solo texto personalizado o catálogo automático, imagen sola y ambos; bienvenida y preguntas permanecen independientes. No envía una imagen arbitraria en Inbox en esta revisión.

## R4: cambio integral del mismo pedido
Desde Inbox: tomar atención, Modificar pedido, editar productos, nombre, teléfono de destinatario, recogida/domicilio, dirección y tarifa manual, efectivo/transferencia. Se conserva identidad del chat y número del pedido. Para entrega confirma cobertura manual; si cambia dirección se limpian coordenadas antiguas y asignación anterior. Para transferencia, cliente aprueba, envía comprobante, encargado verifica banco y referencia antes de aplicar; el pedido queda bloqueado para despacho durante la propuesta vigente. No modifica pedidos ya cobrados, entregados o de transferencia previamente verificada; usa conciliación manual y el flujo de cambio de ubicación existente. Actualiza mediante upgrade con respaldo. No reinstales ni borres datos.

## Domicilios automáticos
`bash install.sh delivery` solicita clave Geoapify oculta, coordenadas y tarifas propias. Guarda solo en business.json privado y reinicia POS si estaba activo. Luego activa modo automático en la APK REAL > Domicilios. Requiere ubicación fija del cliente, ruta disponible y distancia dentro del máximo; en caso contrario pasa a cotización manual. Recargo opcional sábados y domingos; 0 significa ninguno. Nunca compartir business.json ni claves.
