# TARS PET · IA dueña de la conversación

Fecha: 2026-12-21

## Cambio de arquitectura

- Con `business_tools` activo, la IA interpreta primero todos los mensajes compatibles sobre la peluquería.
- Saludos, agradecimientos, preguntas, seguimiento, precios, citas, cancelaciones y reprogramaciones ya no dependen de vocabularios locales para llegar al agente.
- El motor local conserva autoridad exclusiva sobre agenda, disponibilidad, propietarios, mascotas, precios, inventario y confirmaciones.

## Comportamiento

- La IA puede entender formulaciones naturales no previstas y elegir herramientas verificadas de servicios, precios, productos, disponibilidad, citas o información publicada.
- Las respuestas cortas se interpretan usando el historial reciente y la propuesta pendiente.
- Cancelar o reagendar se revisa primero y requiere confirmación vinculada antes de cambiar una cita.
- Las preguntas ajenas a la peluquería se redirigen desde la IA sin convertir TARS PET en un asistente personal.

## Privacidad y seguridad

- Nombres reales, teléfonos, nombres de mascotas, razas, observaciones e identificadores internos continúan procesándose localmente.
- La IA recibe referencias anónimas y estados autorizados.
- Ninguna respuesta del modelo puede crear, cancelar, confirmar o mover una cita sin pasar por la herramienta y validación local correspondiente.
