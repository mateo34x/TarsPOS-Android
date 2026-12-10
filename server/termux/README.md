# TARS POS 1.0.0-rc.1 en Termux

Paquete de integración para el árbol existente `~/TarsXWhatsapp/TarsPOS`. Requiere el código del bot, sus dependencias, la base comercial y la sesión REAL ya vinculada. El ZIP de traspaso contenía sólo parte de ese árbol. Haz el ensayo en una ventana acordada con un número de WhatsApp de prueba y una copia aislada de los datos. La autoprueba `index-diagnostic-new.js` y su sesión `baileys_auth_test` se operan desde su instalación anterior.

## Preparación y respaldo

1. Descomprime el candidato bajo el almacenamiento privado de Termux. Entra en la carpeta extraída y ejecuta `sha256sum -c SHA256SUMS`.
2. En Termux se requieren Node.js ≥22.12, `tar`, `sha256sum` y `flock`. Desde el paquete, ejecuta `npm ci --omit=dev --prefix deps --ignore-scripts` para instalar el transporte WS fijado en el paquete. El bot conserva sus dependencias existentes.
3. Define `BOT="$HOME/TarsXWhatsapp/TarsPOS"` y ejecuta `bash preflight.sh "$BOT"`. Resuelve cualquier ruta ausente. Comprueba que el árbol que usa el bot activo y el directorio de datos/autenticación de `utils/runtime.js` corresponden a esa ruta.
4. Detén de forma ordenada el supervisor y el proceso del bot. Confirma qué instancia atiende el puerto 8766 y que no quede un proceso usando la misma base o sesión. Mantén detenidos los procesos durante el respaldo y el cambio de código.
5. Define `RESGUARDO="$HOME/tars-respaldos/$(date +%Y%m%d-%H%M%S)"`. Crea el directorio padre con `mkdir -p -m 700 "$HOME/tars-respaldos"` y ejecuta `bash backup.sh "$BOT" "$RESGUARDO"`. El tar privado contiene base, credenciales, sesiones, configuración y código. Guárdalo cifrado si sale del dispositivo.

## Integración controlada

1. Ejecuta `bash apply-overlay.sh "$BOT" "$RESGUARDO"`. El script compara la base y las credenciales con el respaldo y conserva los archivos de código reemplazados. No modifica el esquema de la base por adelantado. Los campos de historial nuevos se crean cuando se confirma una operación.
2. Conserva el registro de administradores `$BOT/.tars-app-admins.json`. Si todavía no existe un acceso, ejecuta localmente `node "$BOT/access.js" crear "$BOT" NOMBRE`. Guarda el token en la app. `node "$BOT/access.js" revocar "$BOT" NOMBRE` revoca ese acceso.
3. Carga las variables comerciales habituales desde su archivo privado. Si el recibo usa un teléfono público, establece `POS_PUBLIC_PHONE` con sus dígitos. Desde el paquete ejecuta `bash start.sh "$BOT"`. La API escucha en `127.0.0.1:8766` por defecto. Preserva el lanzador de la versión anterior para el rollback.
4. En la APK conecta a `127.0.0.1` si corre en el mismo teléfono. Usa **TEST** para ejercicios de caja sin impresora ni avisos. La prueba de pedidos de WhatsApp externos usa una sesión y participantes de prueba aprobados, con **REAL** en una instalación controlada. Evita enviar pedidos simulados a una instalación comercial abierta.
5. Para alertas, configura en privado `TARS_INBOX_ALERT_JID` con el JID autorizado y verificado del administrador. Habilita la opción desde el panel en modo REAL sólo durante la prueba acordada y comprueba la espera entre 60 y 3600 s. El indicador de Inbox registra contacto autenticado reciente.

## Tailscale

Mantén primero el acceso local validado. En la prueba remota, verifica que el Redmi recibe conexiones entrantes en su IP de Tailscale. Fija `TARS_API_HOST` a esa IP del Redmi y conserva el puerto 8766. La API se enlaza a una dirección por proceso. Usa una regla de acceso de la tailnet que conceda TCP/8766 sólo al dispositivo o identidad autorizada. HTTP y WebSocket viajan dentro del túnel de Tailscale. Comprueba desde otra red el panel, WS, polling y revocación. Confirma desde un equipo fuera de la regla que no hay acceso. Si Android no permite recibir en la IP de Tailscale, conserva el modo local hasta validar una topología admitida.

## Recuperación

- Si falla una actualización de código, detén el bot y ejecuta `bash rollback-code.sh "$BOT" "$RESGUARDO"`. Antes de arrancar, comprueba la compatibilidad con los datos que puedan haberse escrito durante el piloto. Conserva una copia del estado actual si hubo operaciones.
- Si falla la base principal, conserva el bot detenido. Copia el estado actual a un nuevo respaldo antes de intervenir. `recovery-store.js` permite inspeccionar la base y su `.last-good`. Haz la inspección y restauración primero sobre una copia aislada. La restauración rechaza sustituir una base válida y guarda una copia de la base dañada.
- Para recuperar el respaldo completo, verifica primero `sha256sum -c SHA256SUMS` y extrae `bot.tar` en una **carpeta privada nueva**. Compara pedidos, unidades, pagos y saldos con el último registro comercial. No vuelvas a un respaldo anterior sobre una instalación con ventas posteriores sin reconciliarlas. Nunca arranques simultáneamente las dos copias de la sesión.
- Un aviso en `queued` sigue pendiente. `sending` pasa a `uncertain` tras reiniciar. Los avisos `uncertain` requieren comprobar el historial de WhatsApp del negocio por número de pedido antes de tomar una decisión. `sent` registra una respuesta satisfactoria de Baileys. La entrega en el dispositivo del cliente se valida físicamente.

## Pruebas físicas de aceptación

- Actualización sobre APK previa con la misma firma, teclado R3, borrador, Inbox con pantalla bloqueada, notificaciones y respuesta rápida, pausa y reanudación del bot.
- Pedido externo autorizado con domicilio y recogida. Mover estados desde Pedidos, Inbox y WhatsApp. Repetir una acción simultánea y comprobar un aviso. Venta presencial sin aviso de WhatsApp.
- Cortar internet, guardar una transición offline, restablecer la conexión y reiniciar ambos teléfonos en la secuencia acordada. Comprobar conservación de sesión, pedidos y avisos pendientes.
- Alertas con administrador ausente, reconexión antes de la espera, toma de atención, revocación y destinatario autorizado. Realizar prueba remota de Tailscale entre redes.
- Impresión, comprobantes, caja, unidades y montos. Luego piloto comercial limitado y prueba de rollback con Mateo antes de promover a estable.
