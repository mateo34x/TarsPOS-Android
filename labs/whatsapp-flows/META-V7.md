# V7: pruebas oficiales de ubicación y formulario

No migres el número de producción ni desvincules el POS. Usa un número de prueba de WhatsApp Cloud API de una aplicación propia y un receptor autorizado. En Meta for Developers abre tu aplicación > WhatsApp > API Setup, agrega el receptor autorizado y copia el Phone Number ID y el token de prueba. Utiliza la versión Graph API indicada allí. No compartas el token ni lo guardes en Git. Para mensajes interactivos no plantilla, abre la conversación enviando un mensaje desde el receptor al número de prueba dentro de la ventana permitida.

## Formulario

Abre WhatsApp Manager > Flows, crea un Flow de prueba, importa address-flow.json, valida el JSON en Meta y publica si tu cuenta lo permite. Copia el ID. El selector regional address_message no es un sustituto de este Flow (la documentación de Meta lo limita a India/Singapur).

## Ejecutar

Desde Termux en ~/TARS-Flow-Lab:

```bash
read -r -s -p 'Token temporal de Meta: ' TARS_META_TOKEN; echo
export TARS_META_TOKEN
read -r -p 'Phone Number ID de prueba: ' TARS_META_PHONE_ID
export TARS_META_PHONE_ID
read -r -p 'Versión Graph API (ej. vXX.0, usa la real): ' TARS_META_API_VERSION
export TARS_META_API_VERSION
node labs/whatsapp-flows/meta-lab.cjs location
```

Para el formulario, exporta TARS_LAB_FLOW_ID con el ID publicado y ejecuta `node labs/whatsapp-flows/meta-lab.cjs flow`. Cada prueba requiere PRUEBA META y envía un solo mensaje. Al acabar ejecuta `unset TARS_META_TOKEN`.

El script registra únicamente el ID del último mensaje, receptor, ID de teléfono y token de correlación local; no almacena las respuestas. Para validar un webhook auténtico de tu aplicación de prueba, pasa su JSON por stdin: `node labs/whatsapp-flows/meta-lab.cjs check < webhook.json`. No expone un servidor público ni configura webhooks automáticamente. Comprueba cada prueba antes de enviar la siguiente (solo se conserva el último ID). El webhook debe provenir de tu aplicación autenticada; el parser local no verifica firmas del archivo. Usa datos ficticios y evita compartir archivos con direcciones/ubicaciones reales.

Referencias oficiales: https://developers.facebook.com/docs/whatsapp/guides/interactive-messages y https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/changelog/. Ejemplo de respuesta nfm_reply: https://github.com/WhatsApp/WhatsApp-Flows-Tools/blob/main/articles/creating-surveys/main.py.
