# Build 9 — Cloudflare Private (candidato)
No cambia el bot, sus credenciales ni el binding 127.0.0.1:8766. Mantener Baileys 7.2.1 ya instalado localmente. No aplicar overlay Build 8/9 para esta instalación. Este commit no actualiza las dependencias de la instalación externa TarsXWhatsapp.
 
## Preparación
Cloudflare One solo en iPhone, organización propia, política Allow por identidad y destino IP/32:8766 antes del Block, proxy TCP activo, Split Include IP/32. No crear hostnames públicos ni usar Quick Tunnel con datos reales. Verificar política en logs y reservar IP fija mediante DHCP del router; si cambia IP, actualizar ruta, reglas, Split Tunnels y certificado con nueva huella verificada físicamente. El puente escucha en la LAN: Gateway no controla conexiones LAN directas. TLS con pin y clave API individual protegen las solicitudes; no equivale a firewall local. No abrir puertos WAN ni configurar reenvío del router.

## Instalar solo transporte
Desde el checkout verificado de ios-v100 (no sobrescribir una carpeta con cambios locales):
```bash
cd "$HOME/TARS-iOS"
git fetch origin ios-v100
git switch --detach SHA_VERIFICADO_BUILD9
pkg install openssl
bash server/termux/install-private.sh tls 192.168.1.2
export SVDIR="$PREFIX/var/service"
sv start tars-private-tls
sv status tars-private-tls
curl --max-time 5 --cacert "$HOME/.tars-private/cert.pem" -i 'https://192.168.1.2:8766/api/dashboard?mode=test'
```
Debe ser 401 sin clave. Probar clave inválida (401) y luego una clave individual válida en GET TEST (200, deployment commercial). No registrar ventas de prueba en la base comercial. Verificar que Android sigue consultando por localhost y que WhatsApp recibe. Generar clave en Termux con `node "$HOME/TarsXWhatsapp/TarsPOS/access.js" crear "$HOME/TarsXWhatsapp/TarsPOS" iphone-private` solo si ese nombre no existe; nunca compartir en chat ni guardar en Git. La huella SHA-256 se muestra en el instalador, volver a verla con `openssl x509 -in "$HOME/.tars-private/cert.pem" -outform DER | sha256sum`. Copiar físicamente al iPhone, no obtener del servidor por HTTP.

## iOS
Ajustes → Cloudflare Private. URL https://192.168.1.2:8766, clave individual y huella SHA-256 de 64 hex. Keychain local, sin Access Client ID/Secret, TLS y pin en HTTP y WebSocket; no hay fallback HTTP. Inicia en Pruebas. No instalar certificados raíz globales. Certificado local expira en 365 días; planificar rotación, copiar nueva huella físicamente. Verificar rechazo de pin erróneo y de clave revocada, reconexión, otra red Wi-Fi y ACL. La app puede usar LAN directa con las mismas credenciales TLS; verificar logs Gateway y otra red para demostrar tránsito WARP. No declarar estable sin pruebas físicas, ni habilitar REAL si falla alguna prueba.

## Supervisar túnel
Detener exclusivamente la sesión manual del túnel nombrado (Ctrl+C en esa sesión), mantener bot. Ejecutar `bash server/termux/install-private.sh tunnel`, luego `sv start tars-private-tunnel` y comprobar logs. Solo tras pruebas habilitar `sv-enable tars-private-tls` y `sv-enable tars-private-tunnel`; Termux:Boot existente inicia servicios habilitados. Revocar acceso con access.js, retirar dispositivo de Zero Trust, detener ambos servicios con sv-disable/sv stop. No borrar datos, no restaurar sesión antigua ni reiniciar WhatsApp. SideStore puede necesitar su VPN propia para refrescar la IPA: desconectar WARP temporalmente y restaurarlo después.
 
## Límites
La compilación y tests automatizados no prueban iOS físico ni el túnel real. No push/APNs, no migración SQLite, no detector nuevo de fallos de Baileys. El cambio de dependencias ya aplicado en Termux debe mantenerse y probarse por separado.
