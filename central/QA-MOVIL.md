# Validación móvil aislada de TARS

**Estado de integración.** No hay un Worker de prueba publicado por esta revisión. No uses un servidor con datos comerciales, sesión real de WhatsApp ni claves de producción. El APK de depuración usa el identificador de la app existente. Usa un equipo de prueba y no desinstales la aplicación del negocio. El IPA requiere firma y aprovisionamiento de Apple.

## Qué se ha separado

El archivo `central/cloudflare/wrangler.qa.toml` usa el nombre `tars-mobile-qa`, el módulo `qa-worker.mjs` y un recurso Durable Object llamado `QA_CHANNEL`. No tiene registros de Central, API de administración, rutas de dominio, tokens de aprovisionamiento ni acceso al almacenamiento del Worker actual. No reutiliza la configuración predeterminada de Wrangler. Las ramas POS y PET comparten este mismo módulo de prueba. Publicarlo una sola vez basta para ambas.

El registro secreto QA_REGISTRY tiene una entrada por UUID. Cada entrada contiene el producto, un resumen SHA-256 de la clave del agente de prueba y un vencimiento a las 24 horas. El cliente deriva una credencial con HMAC-SHA256. El Worker empareja sockets y transmite registros TLS cifrados. Los clientes verifican la huella antes de enviar la clave individual dentro del canal. Se mantienen las rutas privadas LAN y la protección original de Cloudflare Access. No se modifica la configuración de red de WhatsApp.

## Validación sin cuenta Cloudflare

En Linux con Node 24, desde la raíz de la rama correspondiente, deja libres los puertos de prueba.

```sh
npm ci --prefix server/installer/runtime-deps --omit=dev --ignore-scripts --no-audit --no-fund
npm ci --prefix central/mobile-qa --ignore-scripts --no-audit --no-fund
node --test central/cloudflare/mobile-test.mjs central/mobile-qa/prepare-test.cjs
bash central/mobile-qa/e2e.sh . --isolated
wrangler deploy --dry-run --config central/cloudflare/wrangler.qa.toml
```

La prueba aislada utiliza certificados y registros efímeros. Rechaza las rutas administrativas, comprueba una clave incorrecta y tres solicitudes concurrentes, corta el TCP del agente durante dos segundos y verifica la reconexión. La prueba Java opcional usa TARS_JAVA_PROBE con el classpath de Probe, ServerEndpoint, MobileTunnel, OkHttp, Okio y Kotlin.

## Archivos del agente de prueba

Usa la rama `integration/pos-termux-20261217` del repositorio TarsPOS-Android. Para obtener una carpeta independiente en Termux, sin sobrescribir descargas existentes, ejecuta lo siguiente.

```sh
d="$(mktemp -d "$HOME/tars-mobile-qa.XXXXXX")" &&
git clone --single-branch --branch integration/pos-termux-20261217 https://github.com/mateo34x/TarsPOS-Android.git "$d" &&
cd "$d" && git rev-parse HEAD
```

Las guías de instalación integradas en las aplicaciones apuntan a una versión anterior del instalador. Para preparar el agente usa la carpeta recién descargada. El servicio de prueba requiere la versión de Node y las dependencias instaladas por el asistente de Termux.

## Antes de una prueba externa

1. Usa una cuenta de pruebas o confirma en el panel que el nombre tars-mobile-qa está libre, que workers.dev está habilitado y que puedes crear Workers y Durable Objects. No sobrescribas un Worker preexistente. Comprueba que el destino y las cuotas corresponden a la cuenta autorizada.
2. Tras obtener autorización de despliegue, usa exclusivamente la configuración explícita de QA. Nunca ejecutes un despliegue sin ese archivo. La revisión simulada debe mostrar únicamente QA_CHANNEL. No actives TARS_MOBILE_ENABLED en el Worker de Central.
3. En un Termux de prueba, instala el servidor desde la rama correspondiente, sin vincular WhatsApp. Elige conexión remota. Si la instalación ya está preparada, ejecuta `bash server/installer/mobile-identity.sh PRODUCTO`. Sustituye PRODUCTO por `pos` o `pet`.
4. Ejecuta `node central/mobile-qa/prepare.cjs PRODUCTO ORIGEN_QA`. Usa el origen HTTPS real devuelto por Cloudflare, sin ruta. Este paso genera credenciales privadas bajo mobile-qa dentro del directorio del producto. No lee ni cambia la vinculación de Central.
5. Carga el objeto JSON mostrado como secreto QA_REGISTRY **solo en el Worker de prueba**. Si pruebas ambos productos, reúne las dos entradas en un único objeto JSON. Conserva las entradas de otros participantes autorizados. No compartas claves ni capturas de la terminal.
6. Ejecuta `node central/mobile-agent.cjs PRODUCTO --qa` en otra sesión de Termux. El proceso de prueba funciona en primer plano. Al terminar usa Ctrl+C. No está registrado para arranque automático.
7. En Android abre el perfil de conexión privada y selecciona Datos móviles. En iPhone usa Ajustes, Conexión, Datos móviles. Pega la URL completa del cliente de prueba, la huella y la clave individual HTTPS que conserva Termux en .setup-iphone-key. Usa Pruebas. La huella debe corresponder al certificado de ese mismo servidor.
8. Desactiva Wi-Fi en ambos teléfonos y prueba desde operadores distintos. Comprueba que puedes consultar el supervisor, el catálogo o la agenda. Interrumpe y recupera Internet. Comprueba que la clave no cambia. No repitas una operación de escritura hasta confirmar su estado. Finaliza la sesión del agente al terminar.

**Pendiente en dispositivos**. Validar cobertura real, tiempos, consumo, segundo plano y cambio de transporte. La selección entre conexión local y móvil es manual. La recuperación automática de la conexión del agente no implica conmutación automática de la aplicación entre los dos perfiles.

## Verificación del 17 de diciembre de 2026

El panel mostraba dos Workers y ninguno usaba el nombre de QA. La cuenta ya tiene un subdominio workers.dev y almacenamiento SQLite para Durable Objects. No se cambió CentralStore ni se publicó el Worker. El consumo de solicitudes se contabiliza en la misma cuenta. Volver a confirmar la disponibilidad y la cuota antes del despliegue.

Wrangler en modo de simulación enumeró únicamente QA_CHANNEL. La prueba local con Miniflare usó registros POS y PET simultáneos, rechazó credenciales cruzadas y vencidas y conservó la pareja válida. Pasaron tres solicitudes simultáneas, la reconexión después de un corte simulado y la comprobación de huella con el cliente Java. El agente QA detiene sus conexiones al vencer el registro. Falta comprobar el despliegue real, iPhone y el recorrido entre operadores.
