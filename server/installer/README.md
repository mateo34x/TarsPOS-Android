# TARS POS Installer 1.0.0 — candidato independiente
Android servidor + cliente Android/iOS. Instalar **solo en un Android nuevo**. No usar en el Redmi comercial existente. No importa sesiones, órdenes, tokens ni certificados. Plantilla de arroz paisa (personal/media/grande), con nombre, dirección, WhatsApp y tres precios configurables. Sin catálogo arbitrario, sin stickers, sin migración SQLite; domicilios manuales inicialmente. Los binarios POS Installer tienen IDs diferentes de los clientes anteriores. iOS es cliente, no servidor. Cloudflare requiere autorización y configuración manual.
 
## Android
Instalar Termux, Termux:API y opcional Termux:Boot de la misma distribución. Abre las apps y quita restricciones de batería. En Termux:
```bash
pkg update
pkg install git nodejs-lts termux-services termux-api cloudflared openssl-tool coreutils util-linux tar curl -y
git clone --branch installer-v100 --single-branch https://github.com/mateo34x/TarsPOS-Android.git ~/TARS-Installer
cd ~/TARS-Installer/server/installer
bash install.sh prepare
bash install.sh pair
```
Introduce nuevo número internacional sin +. En WhatsApp Business → Dispositivos vinculados → Vincular dispositivo → Vincular con número de teléfono; introduce código mostrado localmente. Verifica el dispositivo vinculado. No enviar el código ni las credenciales. La vinculación depende de Baileys y WhatsApp y necesita prueba física. Si falla, no eliminar credenciales ni insistir sin diagnóstico.
```bash
bash install.sh service
```
Abre otra sesión Termux para activar runit, vuelve a esta carpeta:
```bash
bash install.sh start
bash install.sh status
bash install.sh key android-local
```
Instala APK de esta rama; Ajustes/Conectar, host 127.0.0.1, clave individual. TEST inicialmente. El bot nace desactivado. No activar atención real hasta validar datos, impresora, medios y ventas. El proceso no incluye funciones de stickers. La API y el flujo comercial se reutilizan del Build 9.

## Impresora y negocio
Termux:API, OTG, impresora ESC/POS compatible. El instalador incluye un controlador nuevo para dispositivos USB Printer Class 7 con endpoint bulk OUT. Compílalo en el Android: `pkg install clang libusb pkg-config -y`, luego `bash install.sh printer-install`. No sobrescribe un controlador existente. Los modelos USB vendor-specific pueden necesitar el controlador histórico verificado y no se consideran compatibles automáticamente. No copiar recibos ni datos anteriores. `bash install.sh printer` comprueba USB y presencia del ejecutable; no acredita impresión real. Probar antes de aceptar pedidos. Configurar textos del menú, imagen, pagos y personal en la app; la plantilla admite tres tamaños de arroz y conserva su gramática, no otros productos. Domicilios manuales; Geoapify no se hereda. Revisar dirección, precios y texto de transferencia antes de activar. No enviar ventas reales durante ensayos.

## iPhone
Crear túnel nombrado nuevo de Cloudflare, token propio en ~/.tars-tunnel/token (600). Reserva IP del Android, ruta /32, política Allow identidad autorizada TCP/8766 antes de Block, Split Include /32, WARP solo iPhone. No abrir puertos WAN ni usar Quick Tunnel con datos reales. No superponer IP de otros negocios; usar redes virtuales independientes/perfil apropiado o direcciones distintas.
```bash
bash install.sh tls IP_PRIVADA_REAL
sv start tars-private-tls
bash install.sh tunnel
sv start tars-private-tunnel
bash install.sh key iphone
```
Antes de configurar iOS comprueba TLS con curl --cacert ~/.tars-private/cert.pem (401 sin clave). Copia físicamente la huella del instalador y clave. IPA con SideStore, Ajustes → Instalador → Configurar un nuevo negocio. URL https://IP:8766. Pruebas sin ventas, pin incorrecto y clave inválida deben fallar. Verifica otra red, logs Cloudflare, WhatsApp y Android. El puente escucha en LAN, TLS y clave protegen también accesos locales, la ACL Cloudflare no sustituye firewall LAN. No instalar CA global. Ver ios/PRIVATE-CLOUDFLARE.md.
 
## Operación
`bash install.sh stop`, `start`, `status`, `backup` (detiene, crea tar privado con SHA256; no incluye node_modules ni TLS/token externos). `boot` configura arranque opcional solo después de probar; instalar Termux:Boot. Los servicios TLS/túnel se gestionan aparte con sv start/stop; no borrar credenciales. Las claves se revocan con node ~/.tars-pos-installer/access.js revocar ~/.tars-pos-installer NOMBRE. No reenviar respaldos en claro.
 
## Validación y límites
Candidato, no certificado para producción. CI verifica código, configuración aislada, módulos comerciales y perfiles, no vinculación real, APK/IPA física, permisos USB ni Cloudflare real. No detección nueva de fallos silenciosos, no catálogo libre, no servidor en iOS, no configuración automática del panel Cloudflare. No modificar production-v100 ni ios-v100.
