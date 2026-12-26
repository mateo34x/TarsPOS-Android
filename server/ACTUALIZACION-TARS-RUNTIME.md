# TARS Runtime como motor de WhatsApp (TARS_ENGINE=runtime)

Con `TARS_ENGINE=runtime`, el runtime v27 es el único motor de conversación de los clientes de WhatsApp.
El POS conserva catálogo, impresión, pagos, panel, apps y atención humana.
Sin la variable, el comportamiento anterior (TARS Brain / flujo del POS) no cambia.

## Activar
En el archivo `run` del servicio (`$PREFIX/var/service/tars-installer-pos/run`), después de `set -e`:

    export TARS_ENGINE=runtime

Reiniciar: `sv down tars-installer-pos && sv up tars-installer-pos`.
Volver atrás: borrar esa línea y reiniciar. Los pedidos ya registrados siguen en el POS.

## Qué hace
- Cada mensaje de cliente (texto, ubicación, foto o PDF de comprobante, audio) va al runtime. Responde el runtime.
- Pedido en efectivo: se crea en el POS con el mismo número, se imprime y avisa al encargado.
- Pedido por transferencia o pago mixto: se crea en el POS como "verificar transferencia" (etapa verify_transfer), sin imprimir ni entrar a preparación. El encargado lo aprueba o rechaza desde la app (Verificar pago) o con `!pospago <n>`. Al aprobar, el POS lo confirma, lo imprime y avisa al cliente; el runtime recibe el pago como verificado. Al rechazar, el POS pide nuevo comprobante y el runtime queda esperándolo; el siguiente comprobante vuelve el pedido a verificación.
- Pedidos por transferencia que una versión anterior dejó confirmados y sin verificar (con comprobante, sin despachar) se devuelven solos a verificación al primer mensaje; al aprobarlos se imprimen otra vez.
- Antes de cada turno, el estado del POS (despachado, entregado, cancelado, pago verificado) pasa al runtime.
- Después de cada turno, el pago, el monto de transferencia, el domicilio y las cancelaciones del runtime pasan al POS.
- La cotización de domicilio usa la ruta automática del POS (si está en modo automático y con clave). Si no, el cliente pasa a un encargado.
- Solicitudes a medias del flujo anterior: se adoptan en el primer mensaje del cliente y la solicitud vieja queda cancelada.
  Las que esperan a una persona (cotización manual o comprobante en revisión) pasan al encargado.
- Si la IA falla, el runtime usa su respaldo local; no se apaga el servicio.
- Recordatorios (5 min) y reanudación (10 min) los envía el runtime.

## Archivos
`rt-runtime.js`, `rt-domain-pos.js`, `rt-schema.js`, `rt-store.js`, `rt-agent.js` (runtime v27) y `tars-runtime-bridge.js` (puente).
Estado de conversaciones: `data-pos/runtime-state.json`.
Cambio respecto a v27: tras una ubicación o un comprobante, la propuesta pendiente se marca como ya vista, para que un "sí" inmediato se acepte.

## Límites conocidos (sin validar con servicios reales)
- No probado con Cloudflare, WhatsApp, impresora ni apps reales.
- Los avisos de estado al cliente (en reparto, entregado) los envía el POS; el runtime solo sincroniza el estado.
- El domicilio compartido lo calcula el runtime; el POS recibe los campos `joinedWith` y `chargeFee`.
- `redactPersonalData` es opt-in: si falta o es `false`, Runtime mantiene el texto y el contexto originales. Con `true`, `intelligence.runtimeDecide()` intenta enmascarar datos personales detectables con marcadores reversibles de vida limitada a la llamada; no envía el mapa de equivalencias y restaura los datos detectados en los argumentos localmente.
- La redacción **no garantiza anonimización completa**: nombres nuevos sin etiqueta ni contexto (por ejemplo, “Laura Gomez”), variantes no equivalentes de acentos, direcciones informales y otros datos ambiguos pueden no detectarse; un nombre conocido que también sea un producto/palabra independiente puede enmascararse. Los valores conocidos se sustituyen completos, con límites Unicode y normalización NFC, no dentro de palabras como “banana” o “mañana”. No forzar la redacción de nombres sueltos mediante heurísticas que oculten pedidos. Mantener el valor por defecto sin cambios y validar con Cloudflare AI / WhatsApp reales antes de recomendar activarla.
- P0-8-R2: el módulo `pii-redactor.js` se distribuye tanto en la instalación nueva como en la actualización de Termux; también se incluye en el paquete histórico overlay junto con las dependencias comerciales locales. El overlay sigue requiriendo su árbol de bot histórico y no se ha instalado en un dispositivo real.
