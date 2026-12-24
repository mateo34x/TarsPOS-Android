# Actualización de IA POS v6

Actualización exclusiva del servidor TARS POS. No requiere APK ni IPA nuevos.

## Mejoras

- Comprende nombre, teléfono y dirección escritos en una línea, en varias líneas y en cualquier orden.
- Separa teléfonos incrustados en una dirección y conserva únicamente la parte correcta de cada campo.
- Combina datos nuevos con el borrador existente sin volver a pedir información ya guardada.
- Guarda localmente un teléfono o nombre esperado aunque el modelo responda sin llamar la herramienta de actualización.
- Si el cliente cambia productos después de revisar el pedido, muestra inmediatamente la revisión actualizada.
- Si el proveedor falla, mantiene abierta la solicitud y recuerda qué información falta.
- Un fallo transitorio aislado ya no desactiva temporalmente la IA; dos fallos consecutivos aplican una pausa corta.
- El límite conversacional pasa de 30 a 60 llamadas por chat en diez minutos.
- Añade regresiones específicas para contactos, combinación de datos, correcciones, reintentos y privacidad.

## Validaciones conservadas

- Nombre, teléfono y dirección propuestos por la IA deben aparecer literalmente en el mensaje del cliente.
- Un valor inventado o diferente se rechaza sin sobrescribir el pedido.
- Confirmaciones, pagos, cancelaciones, productos y cantidades siguen sujetos a validación local.
- Las versiones anteriores permanecen disponibles en Git para regresar a ellas.

## Privacidad configurable

La v6 permite al modelo leer el mensaje completo por defecto para separar campos escritos libremente. El servidor sigue validando y guardando los datos localmente. Para ocultar nuevamente nombre, teléfono y dirección al proveedor, se puede establecer `"redactPersonalData": true` en la configuración de TARS Intelligence; este modo también elimina esos campos del estado estructurado enviado al modelo.
