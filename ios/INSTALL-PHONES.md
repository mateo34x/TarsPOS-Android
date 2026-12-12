# Instalación y recuperación desde los teléfonos

Consulta el run iOS exitoso asociado al commit del candidato. Descarga el artefacto **TARS-POS-iOS-…** desde Safari con una sesión de GitHub. En Archivos, toca el ZIP para extraer la IPA y `SHA256SUMS`. Conserva una copia del ZIP validado del candidato y de la versión anterior en almacenamiento privado. Los artefactos de Actions tienen vencimiento.

## iPhone 14 con SideStore configurado

1. Usa el mismo Apple ID, equipo de firma y método de instalación que tenía la app anterior. Conserva la app instalada hasta comprobar que SideStore permite actualizarla sobre la existente. El identificador del proyecto es `com.tars.pos.ios`; SideStore puede ajustar el identificador efectivo durante la firma.
2. Activa el mecanismo de conexión local indicado por tu versión de SideStore. En **My Apps**, toca **+** y abre `TARS-POS-iOS-1.0.0-unsigned.ipa` desde Archivos. Espera a que termine la firma. Activa **Modo desarrollador** en Privacidad y seguridad si iOS lo solicita.
3. Abre TARS POS y compara la compilación en Ajustes con la del candidato. Revisa el modo, el perfil de conexión y si Caja muestra una venta pendiente. Si SideStore usa una VPN y entra en conflicto con Tailscale, termina primero la firma, restaura la VPN de Tailscale y verifica la conexión privada.
4. Renueva la firma desde SideStore según el vencimiento que muestre. Si SideStore aún no está instalado o se perdió su emparejamiento, el procedimiento inicial oficial requiere un computador compatible. Con SideStore operativo, la actualización de TARS POS se hace desde el iPhone. [Requisitos de SideStore](https://docs.sidestore.io/docs/installation/prerequisites)

Para verificar desde Android, descarga el mismo ZIP de Actions en el navegador, concede acceso a Descargas con `termux-setup-storage` si hace falta y extrae en Termux. Sustituye el nombre del ZIP por el descargado.

```bash
pkg install coreutils unzip
mkdir -p -m 700 "$HOME/tars-ipa"
cd "$HOME/tars-ipa"
unzip -n "$HOME/storage/downloads/TARS-POS-iOS-ARCHIVO.zip"
sha256sum -c SHA256SUMS
unzip -t TARS-POS-iOS-1.0.0-unsigned.ipa
```

## Android y Termux, piloto aislado

Instala Termux y Termux:Boot desde la misma distribución y ábrelos una vez. Usa la URL del Worker existente en Ajustes del iPhone. Si `config.json` ya está configurado, consérvalo. Si es nuevo, ejecuta `bash ios/autoconnect/setup.sh` y configura la misma clave de publicación como secreto del Worker. Protege la configuración y las claves en almacenamiento privado. El archivo contiene secretos. [AutoConnect](autoconnect/README.md)

```bash
pkg update
pkg install git nodejs-lts cloudflared termux-services coreutils util-linux
cd "$HOME"
git clone --branch ios-v100 --single-branch https://github.com/mateo34x/TarsPOS-Android.git TARS-iOS
cd "$HOME/TARS-iOS"
git log -1 --oneline
bash ios/autoconnect/install-boot.sh
```

Para migrar del lanzador antiguo, detén primero el piloto y su bucle de arranque desde su sesión. Conserva el lanzador histórico con `mv "$HOME/.termux/boot/tars-autoconnect" "$HOME/.tars-autoconnect/legacy-boot"` si existe. Comprueba que 8878 quedó libre. Luego ejecuta el instalador. No uses `pkill node` ni `pkill cloudflared`; podrías interrumpir otros servicios.

Abre una sesión nueva de Termux para iniciar `termux-services`, o carga su script de perfil. Concede a Termux y Termux:Boot la opción de batería sin restricciones y habilita el inicio automático en Android si el Redmi lo ofrece. El archivo de arranque se instala sin cambiar otros hooks. Tras un reinicio, Android puede requerir el primer desbloqueo.

```bash
. "$PREFIX/etc/profile.d/start-services.sh"
export SVDIR="$PREFIX/var/service"
sv-enable tars-autoconnect
sv status tars-autoconnect
tail -n 40 "$HOME/.tars-services/log/tars-autoconnect/current"

install -d -m 700 "$HOME/.termux/boot"
cat > "$HOME/.termux/boot/tars-services" <<'BOOT'
#!/data/data/com.termux/files/usr/bin/bash
umask 077
termux-wake-lock
. "$PREFIX/etc/profile.d/start-services.sh"
BOOT
chmod 700 "$HOME/.termux/boot/tars-services"
```

Comandos de operación. `sv stop` es temporal. `sv-disable` persiste tras reinicio. El hook de Boot lanza el supervisor de todos los servicios que estén habilitados en Termux. `termux-wake-unlock` libera el bloqueo de CPU cuando ya no se necesite ningún servicio persistente.

```bash
export SVDIR="$PREFIX/var/service"
sv status tars-autoconnect
sv restart tars-autoconnect
sv stop tars-autoconnect
sv start tars-autoconnect
sv-disable tars-autoconnect
sv-enable tars-autoconnect
tail -n 60 "$HOME/.tars-services/log/tars-autoconnect/current"
```

Un inicio con éxito registra el puerto local 8878, la asignación de URL y **Dirección publicada**. La primera comprobación espera el registro del conector. Tras caídas hay reintentos progresivos y watchdog. Si el Worker tarda en propagar el cambio, espera y pulsa **Buscar servidor**. Prueba únicamente ventas ficticias.

## Actualizar y revertir el piloto

Usa el SHA del candidato con Actions exitoso. El árbol de código va separado del registro y de las ventas ficticias. Los archivos de respaldo incluyen secretos y se guardan solo en el área privada.

```bash
cd "$HOME/TARS-iOS"
export SVDIR="$PREFIX/var/service"
sv -w 20 stop tars-autoconnect
previous="$(git rev-parse HEAD)"
resguardo="$HOME/tars-pilot-$(date +%Y%m%d-%H%M%S)"
install -d -m 700 "$resguardo"
(umask 077; tar -C "$HOME" -czf "$resguardo/pilot.tar.gz" .tars-autoconnect)
printf '%s\n' "$previous" > "$resguardo/commit"
(cd "$resguardo" && sha256sum pilot.tar.gz > SHA256SUMS && sha256sum -c SHA256SUMS)
git fetch origin ios-v100
git switch --detach SHA_DEL_CANDIDATO
node --check ios/autoconnect/run.mjs
sv start tars-autoconnect
sv status tars-autoconnect
```

Para revertir a una versión compatible con el lanzador, ejecuta `sv -w 20 stop tars-autoconnect`, `git switch --detach "$(cat "$resguardo/commit")"` y `sv start tars-autoconnect`. Conserva los datos actuales durante el rollback. Si debes examinar un respaldo, extrae en un directorio privado nuevo. En iPhone, intenta instalar la IPA anterior firmada con la misma identidad sobre la existente. No desinstales ni borres la app si queda una venta pendiente. Verifica el historial y resuelve primero la conciliación en el servidor original.

## Instalación comercial supervisada

Solo en una ventana autorizada y tras ensayar con sesión, credenciales y datos ficticios propios. El paquete usa módulos existentes en la instalación de Mateo. Conserva el lanzador anterior. No reutilices una sesión de WhatsApp en dos árboles activos. Consulta el [procedimiento de copia y rollback comercial](../server/termux/README.md).

```bash
cd "$HOME/TARS-iOS"
bash server/termux/build-package.sh "$HOME/tars-servidor-candidato.tar.gz"
mkdir -p -m 700 "$HOME/tars-servidor-candidato"
tar -xzf "$HOME/tars-servidor-candidato.tar.gz" -C "$HOME/tars-servidor-candidato"
PKG="$HOME/tars-servidor-candidato/TARS-POS-servidor-1.0.0-rc.2"
BOT="$HOME/TarsXWhatsapp/TarsPOS"
ENVFILE="$HOME/.tars-commercial.env"
cd "$PKG"
sha256sum -c SHA256SUMS
npm ci --omit=dev --prefix deps --ignore-scripts
bash preflight.sh "$BOT"
chmod 600 "$ENVFILE"
```

`ENVFILE` es el archivo local de configuración existente, escribible solo por su dueño. Su contenido debe conservar las variables comerciales verificadas. El supervisor lee ese archivo con Bash. Por defecto la API escucha en loopback. Para Tailscale, usa solo la IP privada autorizada si la prueba del Redmi lo permite. Revisa primero cómo se conecta la APK.

Tras detener el lanzador anterior y comprobar que la sesión y la base se liberaron:

```bash
mkdir -p -m 700 "$HOME/tars-respaldos"
RESPALDO="$HOME/tars-respaldos/$(date +%Y%m%d-%H%M%S)"
bash "$PKG/backup.sh" "$BOT" "$RESPALDO"
bash "$PKG/apply-overlay.sh" "$BOT" "$RESPALDO"
bash "$PKG/install-service.sh" commercial "$PKG" "$BOT" "$ENVFILE"
export SVDIR="$PREFIX/var/service"
sv-enable tars-commercial
sv status tars-commercial
```

Usa `sv status/start/stop/restart tars-commercial` para operación y `tail -n 40 "$HOME/.tars-services/log/tars-commercial/current"` para diagnóstico privado. Los códigos 73 y 78 bloquean el reinicio automático ante conflicto de proceso o sesión/configuración que requiere revisión. No vuelvas a vincular WhatsApp automáticamente.

Para rollback de código, ejecuta `sv-disable tars-commercial`, espera a que `sv status tars-commercial` muestre la parada, respalda nuevamente el estado actual si hubo operaciones y ejecuta `bash "$PKG/rollback-code.sh" "$BOT" "$RESPALDO"`. Valida los datos posteriores a la actualización antes de reactivar el lanzador anterior. Si se añadió un túnel comercial, detén únicamente ese conector. Sigue conservando las sesiones y bases de datos vigentes.
