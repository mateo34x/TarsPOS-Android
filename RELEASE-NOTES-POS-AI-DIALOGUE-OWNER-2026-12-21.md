# TARS POS · IA dueña de la conversación

Fecha: 2026-12-21

## Cambio de arquitectura

- Con `business_tools` activo, todos los mensajes conversacionales compatibles llegan primero a la IA. El flujo tradicional queda únicamente como compatibilidad cuando el agente autónomo no está disponible.
- La IA interpreta significado, contexto y respuestas de seguimiento sin exigir frases, números o vocabularios predefinidos.
- El servidor ya no interpreta el diálogo antes que el modelo. Solo valida propiedad, estado, importes, catálogo, consentimiento vigente y efectos de cada herramienta.

## Funciones verificadas nuevas

- `catalog_info`: nombres y precios reales del catálogo, incluso cuando el mismo mensaje también inicia un pedido.
- `order_eta`: distingue preguntas de tiempo de preguntas de estado y nunca inventa una duración.
- `business_info`: horario, dirección, entrega, pagos, promociones y políticas publicadas.
- Confirmación natural: la IA decide si el cliente aceptó la revisión; el servidor comprueba que corresponda a la propuesta vigente y bloquea negaciones, preguntas y correcciones.

## Regresiones cubiertas

- «Me gustaría un arroz personal a domicilio, ¿cuánto vale?» guarda el producto y responde con el precio verificado.
- «Una parte en Nequi y el resto en efectivo» conserva el pago mixto aunque el monto se indique después.
- «Sí están correctos los datos» y formulaciones equivalentes pueden confirmar sin responder `1`.
- «¿Se demora mucho?» usa la consulta de tiempo, no un estado genérico.
- «Quiero cambiar mi pedido» transfiere el pedido confirmado al procedimiento autorizado sin entrar en un bucle de aclaración.

## Seguridad

- El modelo continúa sin recibir nombres, teléfonos, direcciones, comprobantes o identificadores internos.
- Precios, pagos, pedidos y cambios solo se comunican como hechos cuando una herramienta local devuelve un resultado verificado.
- Los temas ajenos al negocio se redirigen desde la propia IA, no mediante una lista local de preguntas.
