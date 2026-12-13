# Laboratorio TARS WhatsApp interactivo

Rama separada, sin cambios en R6. Utiliza las dependencias ya instaladas de Baileys, sin importar el bot ni copiar su sesión. Vincula una cuenta de ensayo distinta al número del negocio. Solo envía un paquete al receptor propio elegido; no hay ventas, reenvíos automáticos, servidor web ni lectura de pedidos. Cierra con Ctrl+C. La sesión separada se guarda en `~/.tars-whatsapp-flow-lab`; desvincúlala desde WhatsApp al terminar.

**Prueba 1:** botón nativo quick_reply (no es un formulario). El protocolo experimental por Baileys puede ser rechazado o no renderizarse. La aceptación real requiere que el receptor móvil pulse y el laboratorio reciba el token.

**Prueba 2:** formulario nativo con dos campos obligatorios. Importa `address-flow.json` en el creador de Flows de WhatsApp Manager, valida y publica un Flow propio autorizado, y utiliza su ID. El laboratorio no crea ni publica en Meta, no inventa IDs y no garantiza que una cuenta vinculada pueda enviar un Flow; la ruta oficial requiere Cloud API. Un paquete aceptado por el relay no demuestra que el cliente vea el formulario. No se almacena el contenido de las respuestas. Usa datos ficticios.

Ejecutar desde Termux: `bash labs/whatsapp-flows/run.sh`.

Referencias: https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/changelog/ y https://github.com/KING-DAVIDX/btn-baileys (referencia comunitaria de formato; no se instala el paquete).
