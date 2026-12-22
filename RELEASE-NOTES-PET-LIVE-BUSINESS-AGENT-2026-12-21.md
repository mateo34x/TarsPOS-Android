# TARS PET · agente comercial inteligente

Fecha: 2026-12-21

## Qué cambia

- La IA puede decidir, en varios pasos, entre funciones reales de la peluquería: recopilar una solicitud, consultar agenda, adjuntar foto, revisar disponibilidad, cotizar, repetir servicio, consultar una cita, cancelar, reagendar, consultar productos o pedir atención humana.
- Comprende mensajes naturales y compuestos sin obligar al cliente a contestar únicamente con números.
- Conserva el borrador existente durante una actualización y migra los datos ya entregados al nuevo flujo sin comenzar de cero.
- Recuerda sus respuestas recientes de forma redactada para mantener continuidad y no contradecir lo que acaba de explicar.
- Preguntas ajenas al negocio se detienen localmente y no consumen una llamada al modelo.
- Android, iOS y TARS Central muestran el modo `business_tools` y sus métricas agregadas.

## Privacidad y seguridad

- El modelo no recibe nombres reales del cliente o de la mascota, teléfono, observaciones privadas, identificadores internos ni códigos de cita.
- El servidor representa mascotas y citas mediante referencias anónimas. Los valores privados se extraen y guardan exclusivamente en el dispositivo.
- El modelo no escribe directamente en la agenda. Solo solicita herramientas incluidas en una lista cerrada y el motor local vuelve a validar propietario, cita, cupo, duración, catálogo, precio y consentimiento.
- Crear, aceptar, cancelar o reagendar requiere una propuesta vigente y una confirmación explícita vinculada al mensaje correcto.
- Una foto, una cotización o una respuesta del modelo nunca equivalen por sí solas a una cita confirmada o a un pago.

## Comportamiento esperado

- `Sí, está correcta; confirmo la solicitud` puede confirmar una revisión vigente sin exigir que el cliente responda `1`.
- Un mensaje con propietario, teléfono, mascota, raza, servicio y horario conserva todos los datos válidos y pregunta únicamente lo que falte.
- `¿Cuánto falta para que mi mascota esté lista?` consulta la cita/servicio activo; no inicia una reserva nueva.
- `Quiero cambiar la cita de Toby para el lunes a las 4` prepara una reprogramación, conserva el turno original y espera confirmación antes de moverlo.
- Consultas generales sin relación con la peluquería reciben una redirección breve a servicios, citas, precios y productos.

## Validación

La rama ejecuta regresiones completas de PET, pruebas del contrato de herramientas, privacidad de mensajes e historial, continuidad tras reinicio, controles de autorización, TARS Central y compilaciones nativas de Android e iOS. Los binarios se publican como artefactos únicamente si todas las verificaciones terminan correctamente.
