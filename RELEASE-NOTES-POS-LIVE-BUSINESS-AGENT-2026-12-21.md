# TARS POS · agente comercial inteligente

Fecha: 2026-12-21

## Qué cambia

- La IA deja de limitarse a clasificar una intención rígida: puede elegir, en varios pasos, entre funciones comerciales autorizadas.
- Entiende solicitudes naturales y compuestas para iniciar o completar pedidos, cotizar domicilio, consultar el pedido actual, confirmar, cancelar, registrar ubicación y continuar pagos.
- Conserva el contexto del borrador y del pedido abierto para no tratar cada mensaje como una conversación nueva.
- Recuerda también sus respuestas recientes ya redactadas, con identificadores y datos personales ocultos, para no contradecir lo que acaba de decir.
- Las preguntas ajenas al negocio se detienen localmente y no consumen una llamada al modelo.
- Android, iOS y TARS Central muestran el modo `business_tools` y sus métricas agregadas.

## Límites de seguridad

- El modelo no escribe directamente en la base de datos. Solo solicita herramientas incluidas en una lista cerrada.
- Cada herramienta vuelve a validar estado, transición, catálogo, cantidades, pago y confirmación en el servidor local.
- Nombre, teléfono, dirección, ubicación, comprobantes e identificadores privados no se envían al proveedor. El servidor los extrae del mensaje original y solo expone indicadores redactados.
- Precios, totales, estado del pedido y resultados de pago salen de lecturas verificadas; el modelo no puede inventarlos.
- Una operación terminal no se repite automáticamente si el resultado es incierto.

## Comportamiento esperado

- `Sí, está correcta; confirmo el pedido` equivale a una confirmación natural cuando existe una propuesta vigente.
- Un mensaje como `Hola, quiero un arroz personal, es a domicilio, pago en efectivo` puede completar varios campos en un turno y pedir únicamente lo que falte.
- Si ya hay un pedido en preparación, `¿cuánto falta?` consulta ese pedido; no inicia uno nuevo ni solicita otra vez la ubicación.
- Preguntas generales sin relación con el negocio reciben una redirección breve a pedidos, menú y estado, sin convertir TARS en un asistente personal.

## Validación

La rama ejecuta las regresiones históricas del servidor, las pruebas del contrato de herramientas, casos reales de continuidad, controles de privacidad, TARS Central y compilaciones nativas de Android e iOS. Los binarios solo se publican como artefactos cuando esas verificaciones terminan correctamente.
