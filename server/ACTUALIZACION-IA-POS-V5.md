# Actualización de IA POS v5

Esta actualización modifica únicamente el servidor POS. No requiere recompilar ni reinstalar APK o IPA.

## Mejoras incluidas

- La IA responde saludos, agradecimientos, despedidas y seguimientos usando el contexto de la conversación, sin devolverlos al flujo tradicional.
- Cada conversación se procesa en orden para evitar que dos mensajes rápidos alteren el pedido fuera de secuencia.
- Las respuestas incluyen el carrito completo, las observaciones vigentes, la propuesta pendiente, la inactividad y los fallos recientes.
- Los montos de pago mixto comprendidos por la IA se presentan primero como propuesta; solo se registran después de una aceptación natural vinculada al mensaje vigente.
- El cliente puede aceptar, rechazar, corregir o retirar una propuesta con lenguaje natural.
- Todas las herramientas que modifican pedidos, pagos o datos se validan mediante esquemas estrictos antes de ejecutarse.
- Las acciones rechazadas se registran con datos privados redactados para permitir diagnóstico sin guardar nombres, teléfonos, direcciones, ubicación ni comprobantes.
- Después de fallos repetidos se deriva la conversación a atención humana.
- El instalador y el actualizador incluyen y verifican el nuevo módulo de validación.

## Protecciones conservadas

- No se confirma, cancela ni cambia un pedido solamente porque la IA lo sugiera.
- La aceptación debe corresponder a la propuesta vigente y no puede contener preguntas o cambios adicionales.
- Productos, cantidades y observaciones deben estar respaldados por el mensaje del cliente.
- Precios, estados, pagos e información del negocio continúan saliendo de datos verificados por el servidor.
- Las versiones anteriores permanecen en el historial de Git para poder regresar a ellas.

## Verificación

- Pruebas de servidor: 178 aprobadas, 0 fallos.
- Pruebas ampliadas de IA y contratos: 240 aprobadas, 0 fallos.
- Pruebas de recuperación del instalador: 2 aprobadas, 0 fallos.
