# Actualización TARS Brain · etapa 1

Reemplaza el "cerebro" conversacional del POS (modelo, prompt y reglas de respuesta) por el que desarrollamos y probamos en el runtime TARS. Las herramientas del POS (`update_draft`, `confirm`, `quote_delivery`, `order_status`, etc.), el flujo de borradores, los pagos, la impresión y la atención humana **no se tocaron**.

Interruptor: `TARS_BRAIN=legacy` en el entorno vuelve al comportamiento anterior (modelo, prompt, bienvenida y cierre por inactividad previos).

## Qué cambia

- **Modelo** (`commercial/tars-brain.js` + `intelligence.js`): prompt nuevo, corto y adaptado a las herramientas del POS; el candado global `busy` ya no serializa a todos los chats (varios clientes se atienden en paralelo); si la petición tarda más de 3,5 s (`TARS_HEDGE_MS`) se lanza una segunda igual y gana la primera que responda; `max_completion_tokens` 450 y tiempo máximo 15 s.
- **Bienvenida** cálida y variada (según la hora, con el nombre del negocio y, si ya compró, el del cliente). Un saludo solo no llama al modelo.
- **"Sí" claro** (sí, está bien, es correcta, la información es correcta…) a una revisión vigente ejecuta `confirm` directamente; también `confirm_cancel_order` si hay una cancelación propuesta. El modelo no puede confundirlo con un cambio.
- **Temas ajenos al negocio**: herramienta `off_topic` (con filtro del servidor: no se acepta si el mensaje parece del negocio, trae teléfono o dirección, o es un saludo/gracias). Avisa una vez ("este no es un chat para conversar") y luego no responde; al volver al negocio se responde y el siguiente tema ajeno vuelve a avisar.
- **Datos faltantes**: se dicen una vez (la lista, cuando ya se sabe la entrega). Si llegan datos sueltos no se responde; al completarse, el POS encadena solo `review_order` o `quote_delivery` sin otra llamada al modelo. Una pregunta del negocio en medio se responde y agrega "¿Deseas continuar con tu pedido?" una sola vez. Una escritura rechazada sí se explica.
- **Correcciones**: `update_draft` devuelve `changed`; el bot confirma "Listo, actualicé el teléfono (…)" y repite lo que falta.
- **Texto del modelo**: sin preguntas del pedido (las hace el sistema) y sin afirmar que algo quedó registrado.
- **Recordatorio y retomar**: en solicitudes a medias (faltan datos o ubicación) un único recordatorio a los 5 minutos y la solicitud **ya no se cierra** por inactividad; los demás estados mantienen el comportamiento anterior. Si el cliente vuelve tras 10 minutos o más, se muestra lo que dejó, qué faltó y se pregunta si continúa o prefiere una orden nueva (conserva nombre y teléfono y reemplaza la solicitud anterior).

## Instalación

`tars-brain.js` es un archivo plano más en `server/commercial/`; `install.sh`, `upgrade.sh` y la verificación de `runtime.cjs` ya lo incluyen. No requiere migración de datos ni APK/IPA nuevos.

## Pruebas

`npm test --prefix server` incluye `qa/tars-brain-test.js` (10 pruebas nuevas). En este entorno solo falla la prueba que necesita el módulo `ws` y 4 pruebas de ledger/SQLite que ya fallaban igual antes de los cambios. Se actualizaron tres pruebas que fijaban el saludo anterior, la frase del modelo tras un rechazo y el cierre por inactividad.

## Etapa 2

- **Añadir un producto después de confirmar = pedido nuevo.** Herramienta `start_new_order` (solo el producto nuevo, respaldado por el mensaje del cliente). El pedido registrado no se modifica; el bot pregunta si se mantienen nombre, teléfono, dirección y pago del pedido anterior ("sí" copia todo, incluida la cotización del domicilio; "no" pide los datos desde cero; "sí, pero…" copia y deja que el cliente corrija). Antes de confirmar el pedido sigue siendo una solicitud editable (`update_draft`). Ambos pedidos quedan bajo el mismo cliente y `order_status` con `all:true` ("mis pedidos") los lista; con 2 o más activos y sin número también.
- **Domicilio compartido.** El primer pedido a domicilio pendiente en una dirección (confirmado o con transferencia por verificar) es la ancla y paga; los siguientes a la **misma dirección** van sin costo mientras no haya salido ("sin costo si sale junto con tu pedido #X; si sale por separado se cobra $F"). Se recalcula al ofrecer el resumen y al confirmarlo (si el ancla salió, el bot avisa y vuelve a mostrar el resumen con el domicilio).
- **Salidas a reparto.** Para no cambiar el panel ni las apps, "salir juntos" = despachar dentro de una ventana de gracia (2 min; `TARS_SHARED_GRACE_MS`). Pasada la ventana (`tick`): si el ancla salió sin un acompañante, el primero que quedó atrás paga el domicilio y encabeza a los demás; si un acompañante salió sin el ancla, el primero de los que salieron paga; si el ancla se cancela, paga el primer acompañante (de inmediato). Al pagar se suma `deliveryFee` (el total, el efectivo pendiente y las apps se actualizan solos), se sube `stateRevision` y se avisa al cliente por la cola de avisos del POS.
- **Excedente en efectivo.** Si el pedido era por transferencia, pasa a **mixto** con `transferAmount` = lo ya transferido; el domicilio queda como efectivo pendiente y, para marcarlo entregado, el encargado debe confirmar el recaudo (regla que el POS ya aplica a los mixtos). Al despacharse, el aviso añade "Debes cancelar el excedente de $X en efectivo cuando llegue tu pedido".
- Todo va bajo el interruptor `TARS_BRAIN` (con `legacy` se desactiva).

## Pendiente

- Validación con Cloudflare Workers AI real y conversaciones reales de QA; probar el domicilio compartido con despachos reales desde las apps.
- El ticket impreso al confirmar no se reimprime si el domicilio se cobra después.
- Un botón "Despachar juntos" en las apps y el panel (hoy se usa la ventana de gracia).
