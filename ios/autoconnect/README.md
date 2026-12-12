# TARS AutoConnect — piloto iOS aislado
**No es un despliegue de producción.** Quick Tunnels son temporales. El piloto escucha exclusivamente en 127.0.0.1:8878 y nunca reenvía al puerto comercial 8766. No modifica WhatsApp, datos reales, impresora ni contador comercial. Las ventas ficticias se guardan en ~/.tars-autoconnect/demo-sales.json. Inbox queda vacío; gestión real no disponible.
## Instalación en Termux
Deja el bot comercial funcionando. Detén únicamente el túnel de prueba anterior y su servidor 8877 si siguen abiertos. En otra sesión:
```sh
cd ~
git clone --branch ios-v100 --single-branch https://github.com/mateo34x/TarsPOS-Android.git TARS-iOS
cd ~/TARS-iOS/ios/autoconnect
bash setup.sh
```
Si ya clonaste, usa git pull --ff-only en ese directorio. El script crea dos claves aleatorias (no se comparten ni se suben a GitHub). Pulsa Enter para configurar el Worker después.
## Cloudflare (una vez, cuenta propia)
1. En https://dash.cloudflare.com abre Workers & Pages, crea un Worker de tipo Hello World y usa el editor de código. Sustituye su código por el contenido de worker.js; guarda y despliega.
2. En Storage & databases > KV, crea un namespace, por ejemplo TARS_AUTOCONNECT. En los ajustes/bindings del Worker, vincula ese namespace con nombre REGISTRY.
3. En Settings > Variables and Secrets, crea una variable **Secret** llamada PUBLISH_KEY y pega exclusivamente la primera clave generada por setup.sh. Guarda/despliega. No pegues la clave piloto en Cloudflare.
4. Copia la URL HTTPS workers.dev del Worker (formato https://nombre.subdominio.workers.dev). Ejecuta bash setup.sh otra vez y pega esa URL. No se regeneran las claves.
5. En Termux, con el bot en su propia sesión:
```sh
cd ~/TARS-iOS/ios/autoconnect
node run.mjs
```
Cuando aparezca [AUTOCONNECT] Dirección publicada, el registro contiene únicamente la URL, vencimiento y firma. No envía pedidos ni clave piloto al registro.
## iPhone
Instala la IPA de la compilación ios-v100 que incluya AutoConnect. Ajustes > servidor: introduce la URL **del Worker**, no la dirección trycloudflare; en clave introduce la segunda clave PILOTO (no la del negocio ni PUBLISH_KEY). Guarda. Con la app activa consulta y verifica automáticamente la dirección del túnel. El Worker puede tardar hasta alrededor de un minuto en propagar un cambio. Si sale del túnel, el supervisor lo relanza; después de cerrar Termux o reiniciar Android debes iniciar node run.mjs de nuevo. No es servicio de arranque del teléfono.
Prueba una venta ficticia con efectivo. Para transferencias, usa una imagen ficticia, nunca datos personales reales. El comprobante no se conserva en el servidor piloto. La app conserva en memoria una solicitud incierta sin modificarla, y solo permite repetirla en el mismo modo y configuración; tras cerrar la app, consulta el historial antes de volver a crear una venta.
## Pruebas
```sh
node --test test.mjs
```
CI comprueba autenticación, registro vencido, identidad de prueba, rechazo del modo real y rutas comerciales, y repetición idempotente de venta simulada. La prueba local no utiliza un túnel real ni requiere cuenta.
## Límites y producción
El túnel es público pero las rutas de ventas requieren la clave piloto. El registro de descubrimiento contiene solo metadatos públicos firmados. TLS termina en Cloudflare. No uses credenciales ni información real por esta vía. El supervisor publica cada 120 s después de éxito y reintenta si falla; KV puede entregar registros anteriores brevemente. Si la app pierde conexión, espera a la propagación y usa Buscar servidor. Para producción necesitará una conexión estable y controles de acceso/identidad revisados, preferiblemente túnel nombrado y Access; este piloto no habilita REAL. El acceso privado Tailscale previo se conserva. No se han añadido push, inicio automático de Android ni ejecución continua de iOS en segundo plano.

## Build 4: arranque y diagnóstico
El supervisor distingue comprobación del túnel de publicación y usa reintentos con espera creciente hasta 15 segundos. La disponibilidad de Cloudflare y la propagación de KV siguen fuera de nuestro control. Para arranque opcional instala Termux:Boot de la misma fuente/firma que Termux, ábrelo una vez, permite su ejecución y ejecuta `bash install-boot.sh` en el directorio del piloto. Requiere flock (util-linux). No arranques simultáneamente el piloto manual y el de arranque; detén el manual antes de reiniciar en una ventana de prueba. El script no inicia el bot comercial. Deshabilita futuros arranques retirando únicamente ~/.termux/boot/tars-autoconnect. Android puede detener tareas en segundo plano; no se garantiza continuidad. Logs locales en ~/.tars-autoconnect/boot.log.

## Supervisión para el candidato actual

Usa el [manual de teléfonos](../INSTALL-PHONES.md) para instalar `termux-services`, migrar el launcher antiguo y configurar el arranque. Los logs rotan bajo `~/.tars-services/log/tars-autoconnect`. La venta incierta se conserva ahora en un archivo protegido y se recupera manualmente con el ID original. El modo piloto comparte una única clave de descubrimiento y prueba con los teléfonos autorizados; para revocarla, rota la clave del piloto y vuelve a configurar el iPhone. La clave de publicación del Worker es independiente. Como el servidor piloto firma también la huella del alta con esa clave, concilia primero cualquier solicitud incierta.
