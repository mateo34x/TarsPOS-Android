# V8 — Formulario nativo de dirección y barrio

La solicitud de ubicación requestLocationMessage y la lista listMessage + biz/list fueron validadas físicamente por el operador. No se cambian. La opción 0 de V8 solo prueba el formulario con un ID propio publicado. Sin ID no se conecta ni envía nada. No uses IDs ajenos ni migres el número del negocio.

## Crear manualmente (recomendado desde el celular)

1. Abre https://business.facebook.com/wa/manage/ en el navegador, inicia sesión y activa sitio de escritorio si es necesario. Selecciona una cuenta de WhatsApp Business de prueba propia.
2. Busca Flows, crea un Flow de categoría Other y abre el editor JSON. Copia el archivo address-flow.json completo desde el repositorio.
3. Revisa la vista previa, corrige cualquier error que Meta indique, guarda y publica si la cuenta lo permite. Copia el ID. El Flow es estático y no necesita endpoint.
4. En Termux actualiza el laboratorio, ejecuta run.sh, selecciona 0 e introduce el ID. Autoriza PRUEBA. Completa con datos ficticios desde el receptor. Un Flow publicado en otra cuenta no garantiza que Baileys pueda enviarlo desde la cuenta vinculada.

## Alternativa desde Termux

En https://developers.facebook.com/apps/ configura una aplicación WhatsApp de prueba. Obtén WABA ID (no es Phone Number ID), versión Graph API vigente mostrada en tu panel y token que tenga whatsapp_business_management. No compartas el token. Ejecuta desde cualquier carpeta:

```bash
read -r -s -p 'Token Meta: ' TARS_META_TOKEN; echo
export TARS_META_TOKEN
read -r -p 'WABA ID de prueba: ' TARS_META_WABA_ID
export TARS_META_WABA_ID
read -r -p 'Versión Graph API: ' TARS_META_API_VERSION
export TARS_META_API_VERSION
node ~/TARS-Flow-Lab/labs/whatsapp-flows/flow-setup.cjs create
```

Escribe CREAR BORRADOR. El script crea un nuevo recurso y sube el JSON. Si Meta devuelve errores, se detiene; revisa el borrador en WhatsApp Manager. No crea duplicados, no cambia Flows preexistentes y no publica automáticamente. Si la subida falla, conserva el ID del borrador para revisión manual.

Si el JSON fue aceptado, revisa el borrador y ejecuta:

```bash
node ~/TARS-Flow-Lab/labs/whatsapp-flows/flow-setup.cjs publish
unset TARS_META_TOKEN
```

Escribe PUBLICAR FLOW únicamente si deseas publicarlo. Se exige que Meta confirme titularidad, estado DRAFT y ausencia de errores, y luego PUBLISHED. El ID se guarda en local-config.json; nunca se almacena el token de Meta. Si el estado no se puede verificar, recupera el ID manualmente desde WhatsApp Manager.

## Si Baileys no entrega el formulario

Usa la ruta oficial de META-V7.md, con un número de Cloud API de prueba autorizado, dentro de una conversación abierta y con el Flow de la misma cuenta. La respuesta se verifica desde un webhook auténtico; no se promete que Baileys reciba respuestas del número independiente. No se migra producción.

Referencias: https://www.postman.com/meta/whatsapp-business-platform/request/30jvxag/create-flow ; https://www.postman.com/meta/whatsapp-business-platform/request/ar2ufbg/update-flow-json ; https://www.postman.com/meta/whatsapp-business-platform/request/wcidrlg/publish-flow .
