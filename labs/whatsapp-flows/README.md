# Laboratorio TARS WhatsApp interactivo

Rama separada, sin cambios en R6. Utiliza las dependencias ya instaladas de Baileys, sin importar el bot ni copiar su sesión. Vincula una cuenta de ensayo distinta al número del negocio. Solo envía un paquete al receptor propio elegido; no hay ventas, reenvíos automáticos, servidor web ni lectura de pedidos. Cierra con Ctrl+C. La sesión separada se guarda en `~/.tars-whatsapp-flow-lab`; desvincúlala desde WhatsApp al terminar.

**Prueba 1:** botón nativo quick_reply (no es un formulario). El protocolo experimental por Baileys puede ser rechazado o no renderizarse. La aceptación real requiere que el receptor móvil pulse y el laboratorio reciba el token.

**Prueba 2:** formulario nativo con dos campos obligatorios. Importa `address-flow.json` en el creador de Flows de WhatsApp Manager, valida y publica un Flow propio autorizado, y utiliza su ID. El laboratorio no crea ni publica en Meta, no inventa IDs y no garantiza que una cuenta vinculada pueda enviar un Flow; la ruta oficial requiere Cloud API. Un paquete aceptado por el relay no demuestra que el cliente vea el formulario. No se almacena el contenido de las respuestas. Usa datos ficticios.

Ejecutar desde Termux: `bash labs/whatsapp-flows/run.sh`.

Referencias: https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/changelog/ y https://github.com/KING-DAVIDX/btn-baileys (referencia comunitaria de formato; no se instala el paquete).

## Laboratorio ampliado
Opciones 3 (recogida/domicilio), 4 (lista de productos), 5 (solicitar punto fijo de ubicación), 6 (efectivo/transferencia) y 7 (confirmar/rechazar). Cada ejecución autoriza un único mensaje ficticio, sin afectar pedidos. Se comprueba el ID único de cada selección y el destinatario. Una respuesta de texto citada se distingue de una respuesta nativa. Para ubicación no se imprimen ni guardan coordenadas; si no hay cita, solo se confirma recepción de un punto fijo, no el origen del botón. No se admiten ubicaciones en vivo. Los formatos de lista y ubicación se inspiran en referencias comunitarias y requieren prueba física. La opción 2 sigue requiriendo Flow propio publicado; no se sustituye por botones.

## Secuencia automática
Opción 0 (predeterminada): cinco pruebas encadenadas, entrega → lista → ubicación → pago → confirmación. Un único consentimiento PRUEBA limita el número de mensajes. Cada respuesta válida de ese receptor activa el siguiente. OMITIR avanza y DETENER termina. Sin respuesta durante 3 minutos se detiene sin enviar más. Las respuestas de ubicación se marcan como parciales hasta verificar visualmente el selector. Configura los números una vez mediante `TARS_LAB_SENDER=... TARS_LAB_RECIPIENT=... bash labs/whatsapp-flows/run.sh`; se guardan localmente en `~/.tars-whatsapp-flow-lab/local-config.json`, permisos 600, no en Git. La sesión conserva su directorio anterior. Si el emisor coincide con el número del servidor POS detectado en business.json, se muestra una advertencia antes de autorizar la secuencia. Pausa el bot principal manualmente para evitar que procese mensajes de prueba; el laboratorio nunca detiene ni modifica ese servicio. Si existe un Flow propio publicado, TARS_LAB_FLOW_ID añade una sexta prueba; si no, se omite. No se guarda contenido de ubicaciones ni formularios.
