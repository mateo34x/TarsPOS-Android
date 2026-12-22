# Actualización de IA PET v2

Actualización exclusiva del servidor TARS PET. No requiere compilar ni reinstalar APK o IPA.

## Mejoras

- Comprensión de fechas y horas expresadas naturalmente, con revisión obligatoria antes de confirmar.
- Evidencia textual para especie, sexo, tamaño, servicio y cantidad propuestos por la IA.
- Esquemas estrictos para validar los argumentos de todas las herramientas PET.
- Compatibilidad opcional con respuestas estructuradas del proveedor y retroceso seguro si no las admite.
- Rechazo natural de propuestas pendientes sin alterar citas confirmadas.
- Reanudación controlada después de un traspaso automático; una conversación tomada por personal nunca vuelve sola al bot.
- Notas de voz y fotografías sin solicitud activa mantienen el bot disponible y marcan la conversación para revisión.
- Fotografías JPEG de hasta 5 MB con validación y manejo de errores de descarga.
- Contexto de inactividad y fallos recientes para mejorar continuidad y escalamiento.
- Registro redactado de acciones rechazadas para diagnóstico sin conservar datos privados visibles.
- Pruebas específicas de endurecimiento incorporadas a los flujos de validación PET.

## Seguridad y recuperación

- Las citas, compras, cancelaciones y reagendamientos conservan confirmación local obligatoria.
- Los datos privados se extraen localmente y no se aceptan desde argumentos inventados por el modelo.
- El actualizador incluye y verifica el nuevo módulo `tool-schemas.js`.
- El instalador crea un respaldo privado antes de activar el código y restaura la versión anterior si falla la comprobación.
- Los commits anteriores permanecen disponibles en Git para regresar a cualquier versión previa.
