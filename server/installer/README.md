# TARS POS Installer R5 — instalación y actualización
Solo Android limpio. iOS es cliente, no servidor. No copia ventas, sesiones, productos ni credenciales. Catálogo inicial vacío. Android e iOS permiten crear, editar y retirar productos en Ajustes → Productos; se conserva la versión histórica de nombre/precio por pedido. Máximo 100 activos y 512 versiones de producto. El bot reconoce nombres de catálogo en texto; verificar nombres y variantes antes de producción. El catálogo es compartido incluso en modo Pruebas, las ventas TEST y REAL permanecen separadas.

Instala Termux y Termux:API de la misma distribución, y opcional Termux:Boot. Abre las apps y quita restricciones de batería. **Un solo comando** en Termux:
```bash
pkg install git -y && git clone --branch installer-v100 --single-branch https://github.com/mateo34x/TarsPOS-Android.git ~/TARS-Installer && bash ~/TARS-Installer/server/installer/install.sh all
```
Si ya tienes el checkout, actualiza la rama y vuelve a ejecutar `all` para reanudar. Una instalación vinculada de R2, R3 o R4 puede usar directamente el procedimiento `upgrade` de abajo.
```bash
git -C ~/TARS-Installer pull --ff-only origin installer-v100 && bash ~/TARS-Installer/server/installer/install.sh all
```
El asistente instala dependencias, acepta nombre y dirección opcionales y pide el número internacional para la vinculación, crea base vacía, solicita código de WhatsApp, compila controlador USB, instala e inicia supervisor, comprueba API y genera clave local. Si encuentra preparación antigua sin sesión ni pedidos pregunta si puede apartarla; no borra datos. Si se interrumpe, repite el comando all sin volver a vincular una sesión registrada. La APK tiene botón de preparación. El código WhatsApp debe autorizarse en Dispositivos vinculados. No enviar claves ni tokens al chat. El bot nace desactivado: añade productos, configura menú/pagos y valida antes de activar.

## iOS y Cloudflare
El asistente permite configurar TLS/túnel si ya tienes token, ruta privada y políticas autorizadas en Cloudflare. Sigue ios/PRIVATE-CLOUDFLARE.md: ruta /32, identidad autorizada TCP/8766, Split Include, WARP iPhone, no abrir puertos WAN. El token se introduce localmente oculto. Instala IPA mediante SideStore, Ajustes → Instalador, URL HTTPS, huella del certificado y clave individual. Verifica otra red y acceso no autorizado; el puente escucha en LAN y no es firewall. Si no tienes Cloudflare listo, puedes omitir esta parte y ejecutar all después.

## Operación y límites
`install.sh start|stop|status|backup`; backup detiene servidor y guarda datos sensibles, no incluye TLS/token externos. Arranque con Termux:Boot opcional, validar físicamente. Controlador USB Printer Class 7 bulk OUT; algunos modelos requieren controlador diferente. Concede permisos y comprueba impresión; transferencia USB no confirma papel. No instala aplicaciones Android/iOS silenciosamente ni crea una cuenta Cloudflare por ti. No incluye funciones sticker. La APK/IPA y WhatsApp, impresora y túnel requieren validación física. No modificar production-v100 ni ios-v100.

## Actualizar R2, R3 o R4
```bash
git -C ~/TARS-Installer pull --ff-only origin installer-v100 && bash ~/TARS-Installer/server/installer/install.sh upgrade
```
El supervisor escucha solo en loopback 8766 y reenvía al bot interno 8768. La ruta Cloudflare privada /32 TCP 8766 y certificado no cambian. Los botones están autenticados con la misma clave individual de administrador. No ejecutan texto arbitrario. El supervisor permanece activo cuando el POS se detiene; si Termux, Android o WARP/túnel dejan de funcionar, iOS no puede arrancarlo. Arranque automático requiere Termux:Boot y permisos de batería. Vincular solo si no hay sesión registrada; no se borra una sesión existente. Registros muestran eventos sanitizados del supervisor, no el log crudo de WhatsApp. Respaldo privado permanece en Android. El modo de impresión existente se conserva (automático por defecto en R2); en Ajustes elige Sin impresora para permitir cambios de pedidos en efectivo sin impresión confirmada. Nuevas instalaciones nacen sin impresora. Menú permite solo texto personalizado o catálogo automático, imagen sola y ambos; bienvenida y preguntas permanecen independientes. No envía una imagen arbitraria en Inbox en esta revisión.

## Ajustes del negocio en Android e iOS

Abre **Ajustes → Configuración del negocio**. Desde ahí se administra la identidad comercial, la imagen, los horarios informativos y las modalidades de entrega. Menú y mensajes incluye bienvenida, despedida, medios de pago y el editor de menú. La disponibilidad manual se aplica en tiempo real desde el control de apertura/cierre. Impresora ofrece los modos sin impresora, manual y automático. El número público puede cambiar mientras la sesión vinculada sigue siendo la misma.

**Configuración de domicilios** guarda el modo, origen, tarifas y un recargo con días, ventana horaria y distancia mínima. Usa coordenadas manuales, ubicación autorizada en Android o el centro del mapa en iOS. La simulación y la prueba de conexión usan los ajustes ya guardados. Geoapify calcula por carretera en modo motocicleta. Sin ruta, por fallo o fuera de cobertura, el pedido se conserva para cotización manual. No se reinicia el bot. El ajuste afecta cotizaciones nuevas; la clave se guarda en el directorio privado y la API solo informa si está configurada.

## Cambiar un pedido desde Inbox

Toma la atención y abre **Modificar pedido**. El formulario incluye el importe anterior, campos actualizados y diferencia. Si cambia la dirección, el servidor descarta las coordenadas anteriores y puede recalcular con coordenadas nuevas. El cliente aprueba o rechaza con un código del mismo pedido. No se modifican pedidos despachados o entregados. En una modificación de pedido pagado, los abonos y las devoluciones requieren verificación explícita y referencia. Las transferencias adicionales requieren comprobante. Si existe dinero recibido y el cliente quiere cambiar de medio de pago, concilia primero el medio anterior fuera de este flujo. El historial registra los valores anteriores y nuevos, usuario y fecha.

## Respaldo, rollback y aceptación física

`upgrade` comprueba la estructura del catálogo y conserva las copias privadas en `~/tars-respaldos`. Verifica el SHA-256 del respaldo antes de reemplazar el código. Si falla la validación o el arranque, restaura el código anterior y el servicio previamente activo. Los archivos de datos se conservan incluso si el nuevo proceso alcanzó a escribir. El respaldo completo contiene datos, sesiones y claves. Mantenlo en almacenamiento privado y cifra cualquier copia que salga del dispositivo. Para una recuperación manual, valida SHA-256 y extrae el respaldo en una carpeta distinta antes de comparar los registros con los datos vigentes. Evita arrancar dos copias de la misma sesión.

Para aceptar el candidato, instala la APK y la IPA sobre una R2–R4 con firmas compatibles en dispositivos de ensayo. Verifica instalación limpia, interrupción y reanudación de la vinculación, primer arranque, USB, actualización y rollback. Comprueba el mismo perfil en Android e iOS, renueva tarifas sin reinicio y prueba Geoapify con una ubicación ficticia dentro y fuera de cobertura. Recorre cancelación del cambio, aprobación, abonos y devoluciones con pedidos de prueba y verifica el mismo ID. La IPA necesita firma local mediante SideStore. La APK de CI está firmada para depuración; Android solo admite actualización directa si la clave de firma coincide. Si no coincide, conserva la app instalada y usa un equipo de ensayo o una compilación firmada con la clave anterior.

## Control del servidor y acceso privado

**Ajustes → Control del servidor** consulta al supervisor autenticado aunque el POS esté detenido. Las tarjetas muestran el estado real, y la cuadrícula permite iniciar, detener, reiniciar, consultar, respaldar, revisar registros, vincular WhatsApp y comprobar USB. El interruptor escribe la configuración de Termux:Boot del POS; instala y abre Termux:Boot y comprueba el primer desbloqueo y las restricciones de batería en el dispositivo.

En el mismo Android, **Recuperar supervisor** es opcional. Instala una versión compatible de Termux, habilita `allow-external-apps=true` en `~/.termux/termux.properties`, recarga con `termux-reload-settings` y concede a TARS el permiso Android para ejecutar comandos en Termux. El botón llama a una ruta fija del instalador, sin argumentos editables, y vuelve a consultar estado. Si Termux no acepta la solicitud, abre Termux y ejecuta `bash "$HOME/.tars-pos-installer/recover-control.sh"`. iOS usa la conexión privada al mismo supervisor.

En ambas apps configura `https://IP-privada:8766`, la clave individual y la huella SHA-256 o el certificado PEM verificado en el Android servidor. Usa la prueba de conectividad antes de guardar. La huella y el certificado deben coincidir cuando se ingresan ambos. iOS usa Keychain. Android migra la clave anterior a Android Keystore y utiliza la misma validación para HTTPS y WSS. El estado TCP/HTTPS de la prueba se informa por separado del conector Cloudflare. Los nuevos conectores exponen la comprobación de borde solo por loopback; un conector antiguo puede indicar que su proceso está en ejecución y que el estado del borde está sin confirmar. Verifica el tránsito WARP desde otra red. [Guía de Cloudflare privado](../../ios/PRIVATE-CLOUDFLARE.md)

**Comprobar impresora** detecta el dispositivo USB y solicita permiso en Android. **Imprimir prueba USB** envía un comprobante identificado como prueba y conserva los registros de ventas. Una prueba enviada al USB requiere comprobar el papel. Los modos sin impresora, manual y automático siguen en Ajustes. La cola automática registra el estado y permite continuar con ventas aunque el dispositivo no responda. Si un proceso se interrumpe durante una impresión, revisa el papel antes de pedir otra copia.

## R5: verificación de arranque en instalación limpia
El paso 5 espera el dashboard autenticado con catálogo válido; HTTP 401 sin credenciales solo prueba que el supervisor escucha, no que el POS esté listo. Reintenta errores transitorios y diferencia rechazo de clave de incompatibilidad. Si se agotan los intentos, conserva datos, clave y vínculo; muestra estado de servicios y permite reanudar con `all`. No rota claves automáticamente.

## R6: solicitar ubicación desde Modificar pedido
Desde Inbox, toma atención y abre Modificar pedido → Domicilio → Solicitar ubicación al cliente. WhatsApp solicita un punto fijo de ubicación actual, luego dirección y barrio con etiquetas. Ambos se rellenan automáticamente; la solicitud no modifica el pedido. Si Geoapify automático responde, se sugiere tarifa y distancia; si falla o está en manual, abre Maps y confirma la tarifa manual. La ubicación fija no es rastreo continuo. Se puede descartar o dejar vencer a los 30 minutos sin cancelar el pedido original. Envía la propuesta completa para aprobación con el mismo consecutivo. Las modificaciones de pago conservan las protecciones R5. Android/iOS R6 requieren actualizar servidor mediante upgrade. Mantener R5 si las pruebas R6 no terminan exitosamente.

### R6 corrección API de captura de domicilio
Se permiten las acciones autenticadas `requestDeliveryCapture` y `discardDeliveryCapture` en `/api/inbox`. La regresión de captura pasa por HTTP real, verifica autenticación, rechazo de acciones desconocidas y el flujo de propuesta. Basta actualizar el servidor; no requiere APK/IPA nueva.

### R6 confirmación simplificada
El cliente puede escribir `Confirmo cambio` o `Rechazo cambio` con una única propuesta vigente, o citar el mensaje de la propuesta (se verifica su ID de WhatsApp). Los códigos antiguos siguen admitidos. La aprobación no aplica el cambio ni verifica pagos por sí sola; se mantienen la revisión del encargado y la vigencia de 15 minutos. Si la cita corresponde a una propuesta anterior, no se modifica nada. Actualizar solo el servidor.

## Candidato: instalación guiada y recuperable de acceso iPhone

En esta rama, `install.sh all` ofrece la configuración de iPhone por defecto. Detecta la IPv4 de wlan0 por Node (sin netlink), reutiliza TLS y credenciales existentes, comprueba HTTPS sin autenticar (401) y con clave individual TEST (200), y habilita TLS en runit. El acceso remoto se ofrece una vez; si existe un token local, se reutiliza sin pedirlo. Se comprueba el borde de Cloudflare en 127.0.0.1:20246/ready antes de habilitar el conector en el arranque. El estado del borde no prueba que WARP, la ruta o las políticas estén correctos.

Para una instalación existente de esta familia, con el POS ya operativo y las dependencias instaladas, ejecuta `bash server/installer/setup-remote.sh` desde el checkout de la rama. Si el certificado no coincide con la IP, falta una parte del par TLS o la clave individual ha sido revocada, el asistente se detiene sin sobrescribir los datos ni rotar automáticamente. La clave bootstrap del iPhone se guarda con permisos 0600 en el directorio privado, igual que la de Android; no se publica ni comparte. Un instalador Android solamente puede omitir el paso iPhone. Completa los campos en iOS y autoriza el acceso a la red local si se solicita.

Cada negocio necesita un túnel y políticas aislados, ruta /32 privada, reserva DHCP y un iPhone autorizado en WARP. Si se administra una organización común con IP repetidas, aislar mediante redes virtuales y políticas específicas; nunca reutilizar un token entre negocios ni abrir puertos WAN. La creación de la configuración en Cloudflare y la inscripción WARP aún son externas al instalador; una futura herramienta de aprovisionamiento central deberá mantener el token administrativo fuera de los móviles. Termux:Boot debe estar instalado, abierto y sin restricciones de batería. Antes de REAL, comprobar Wi-Fi, datos móviles con WARP, rechazo de acceso no autorizado y arranque físico tras reinicio. Si el usuario no elige remoto, se permite únicamente acceso local. No declarar este candidato estable hasta pasar aceptación física.

## R7.1: instalación inicial
Build 20: el comando all espera runit antes de iniciar POS, supervisor, TLS y túnel; verifica arranque persistente y huella desde DER. Si falla el acceso remoto solicitado permite reintentar sin salir del asistente; al abandonar informa que queda incompleto. El token, ruta privada y política WARP por negocio aún requieren aprovisionamiento externo; confirmar WARP desde otra red y reinicio físico. No modifica producción.
