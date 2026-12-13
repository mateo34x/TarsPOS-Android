# TARS Forms V9 — laboratorio independiente

Formulario web móvil, dirección, barrio e indicaciones opcionales. No necesita Meta Business, Cloud API ni Flow ID. WhatsApp sigue utilizando su infraestructura mediante Baileys. No modifica el POS ni crea ventas. Se reciben valores de prueba en memoria, no se persisten ni se muestran en logs. El vínculo es secreto, de un único uso, vence en 10 minutos y no autentica la identidad de quien lo abre. No uses datos reales ni reenvíes enlaces.

## Vista previa local (sin red pública)

```bash
git clone --branch lab-tars-forms --single-branch https://github.com/mateo34x/TarsPOS-Android.git ~/TARS-Forms-Lab
node ~/TARS-Forms-Lab/labs/whatsapp-flows/forms-preview.cjs
```

Abre el enlace impreso en el navegador del mismo Android donde corre Termux. Se cierra tras el envío o el vencimiento.

## Prueba de WhatsApp desde otro teléfono

Requiere un dominio HTTPS propio con un proxy inverso o túnel autorizado que enrute a http://127.0.0.1:8789 en el Android. El laboratorio no instala, registra ni configura un proveedor de túneles ni publica automáticamente un puerto. No uses HTTP público. Mantén el proxy activo solo durante la prueba. Debe conservar Origin y enrutar /f/ sin registrar enlaces sensibles. No expongas el puerto del POS.

Con el POS pausado, ejecuta:
```bash
bash ~/TARS-Forms-Lab/labs/whatsapp-flows/run.sh
```

Selecciona 0, introduce el origen HTTPS sin ruta (ej. https://forms.example.org, sustituye por el tuyo), escribe PRUEBA. Usa el receptor propio ya configurado. Recibirás un enlace por WhatsApp; abre y completa datos ficticios. Se confirma el resultado automáticamente en Termux tras POST válido. El formulario no abre un WhatsApp Flow nativo. La prueba local no valida el proxy, HTTPS ni el cliente físico. El navegador debe enviar Origin coincidente. Para detener, DETENER o Ctrl+C; se invalida el enlace. El cliente POS existente y su IPA no incluyen Forms todavía.

Siguiente fase: conexión real a un pedido en POS, validación de titularidad de cliente, revisión y confirmación antes de aplicar, campos configurables, persistencia protegida y despliegue HTTPS. No usar el laboratorio en pedidos reales.
