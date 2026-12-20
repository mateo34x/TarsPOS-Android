# TARS POS · auditoría del diálogo de WhatsApp

## Reproducción

En la revisión del instalador móvil `f5af4b2`, una solicitud de arroz personal con un plan ORDER produjo cuatro envíos con el menú de texto y cinco en la reproducción privada con imagen y texto. En `commercial.handle`, el plan caía en la creación tradicional del borrador. Las líneas 1473 y 1474 llamaban primero a `draftFlow.greet` (bienvenida, `sendMenu`, pregunta de entrega) y después a `draftFlow.handle` → `advance` (la misma pregunta). No hizo falta recibir dos notificaciones de Baileys.

En la base de integración `621cd59`, el modo silencioso evitaba esa combinación concreta, pero una apertura sin productos volvía a enviar tres mensajes y la llegada del producto repetía entrega. El menú exacto, la cancelación, el estado y otras consultas podían contestar antes de `agentTurn`. El proxy `agentSocket` personalizaba la primera salida y dejaba pasar las siguientes. Además `fallbackAgentPlan` fabricaba un saludo o una acción DATA si el plan del proveedor era inválido. El mismo saludo podía proceder del modelo o de la plantilla `pos_greeting`. La frase «No te entendí» no está codificada en esos servidores. Se ensaya con un CLARIFY simulado. Un formulario sin etiquetas separado por comas terminaba completo en dirección.

## Recorrido vigente

1. El servidor instalado usa `server/installer/runtime.cjs`. El listener de `messages.upsert` acepta notify vigente, descarta ecos, serializa el lote y reclama el identificador en `inbound-ledger` cuando está provisionado. La distribución de integración con el bot anterior usa `server/commercial/index.js`, que llama a `commercial.handle` antes de los plugins. Son entradas alternativas.
2. `createPOS.handle` serializa el acceso a la base, valida cliente, antigüedad y duplicados persistidos. Los grupos administrativos, las demostraciones y la atención humana asignada están fuera del turno automático. El laboratorio autónomo se activa únicamente por inyección en QA.
3. `customerTurn` obtiene el estado y valida la evidencia original sin escribir en el pedido. `runDialogue` llama a `intelligence.agentTurn`. El proveedor recibe vocabulario filtrado e indicadores, sin el formulario. Un plan válido pero contradictorio con datos fiables admite una sola solicitud de corrección antes de ejecutar herramientas. Una indisponibilidad o un plan inválido devuelve el aviso explícito. Una petición expresa de encargado también puede entrar en Inbox durante la caída.
4. La respuesta directa o el resultado de una herramienta termina el turno. El router híbrido `createTurnRouter`, `greet` y el adaptador antiguo `draftFlow.handle` quedan fuera. `draftFlow.evaluate` y `advance` devuelven datos verificados. `sendAgentResponse` es el único transporte al cliente por turno automático. Solo el menú configurado en modo `both` permite imagen más texto. Los avisos al administrador son independientes.
5. La revisión guarda su ID tras el envío. La cancelación requiere intención expresa o la opción 3 del resumen vigente, y después aceptación actual vinculada a la revisión. Los envíos inciertos no se reintentan automáticamente. El control de duplicados no garantiza recepción por parte de WhatsApp.

## Pruebas privadas

Usar Node 24 y las dependencias del servidor. La salida de procedencia es optativa. Desactivar la variable tras el diagnóstico y proteger los identificadores.

```bash
npm ci --prefix server --ignore-scripts
npm test --prefix server
TARS_POS_TRACE=1 node server/qa/dialogue-test.cjs
```

Para probar una exportación privada, fuera del repositorio, usar el siguiente comando con unzip disponible.

```bash
TARS_POS_CHAT_ZIP="$HOME/Downloads/exportacion-privada.zip" \
  node --test-name-pattern='replay privado' server/qa/dialogue-test.cjs
```

El lector busca el saludo citado y las dos respuestas de incomprensión. La regresión privada verifica las seis entradas, el menú con imagen y texto, la transferencia, el formulario completo y la consulta del dato pendiente tras reiniciar. Conserva los mensajes multilínea y falla si los límites no son reconocibles. El ensayo simula identificadores, modelo, catálogo y transporte, no envía el chat a ningún servicio. Los archivos de prueba usan un directorio temporal aislado. El archivo exportado no contiene las decisiones originales del modelo. La prueba con exportación real requiere el ZIP y es independiente de las pruebas sintéticas.
