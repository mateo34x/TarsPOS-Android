# Estado de integración · Intelligence PET

Base de integración verificada en GitHub: `321204c` en `integration/pet-termux-20261217`. La primera revisión quedó en `af994ab` ([PR 5](https://github.com/mateo34x/TarsPOS-Android/pull/5)).

Validación de producción PET: la rama `production/pet-integration` ejecuta el agente IA exclusivo por defecto. Con `TARS_TEST_MODE=1`, la suite combinada `intelligence-test.cjs` + `pet-test.cjs` pasó 162/162 pruebas (sin fallos), incluyendo reservas, múltiples mascotas, cancelación, reagendamiento, pagos mixtos, inventario y recuperación.

| Área | Estado y evidencia |
| --- | --- |
| Inventario y horarios | El flujo activo de Intelligence lee el horario configurado y el catálogo comercial. Los productos sin existencias quedan fuera de la respuesta. Las consultas directas de cupos leen la agenda para la fecha solicitada sin crear una reserva. La consulta de catálogo comparte el filtro con el agente de laboratorio. |
| Contexto y permisos | La atención humana explícita queda registrada en Inbox durante una caída del proveedor. La prueba de regresión verifica dos conversaciones y comprueba que la derivación no modifica la otra ni registra citas. Se mantienen el aislamiento de citas, las confirmaciones y los controles de capacidad. |
| Proveedor | La comprobación de configuración exige la respuesta OK y conserva credenciales si la prueba falla. Una rotación invalida la caché y descarta respuestas en curso de la configuración anterior. El enfriamiento por autenticación se libera al cambiar la credencial y el de cuota se conserva para la misma cuenta. Se verifica con respuestas de prueba, sin invocar Workers AI. |
| Conversaciones y contratos | 271 pruebas Node de contratos, aislamiento, inventario, citas, enrutamiento, transporte e instalación. `npm test --prefix server` superó 41 pruebas comerciales y los chequeos de sesión, carga y revocación WebSocket. Las conversaciones automatizadas usan sockets sintéticos. |
| Termux e instalación | El smoke test Linux arranca el proceso PET y verifica HTTP y rechazo de una clave ajena. Las pruebas de actualización comprueban respaldo y reversión con supervisor simulado. |
| Transporte y clientes | El Worker aislado y el runtime real verificaron WSS y TLS interno, con rechazo de credenciales ajenas y caducadas, concurrencia y reconexión tras una interrupción. Android PET compiló y pasó 20 pruebas unitarias y lint con cero errores. Quedan por verificar Termux físico, las aplicaciones PET conectadas al agente de QA y el cambio entre operadores. |
| Bloqueado | No hay número ni sesión WhatsApp de QA autorizados en el entorno, ni credenciales de Workers AI de QA con presupuesto verificado. Falta la validación de extremo a extremo con ambos servicios. GitHub devuelve 404 para `mateo34x/TarsPOS` con el acceso conectado. |

Las consultas directas sobre promociones y condiciones comerciales leen el texto publicado por el negocio. Si falta, el asistente comunica que carece de información verificada. El caso forma parte de la suite automatizada y no habilita operaciones.

## Contratos, actualización y reversión

El proveedor sigue usando `~/.tars-intelligence/config.json`, Cloudflare Workers AI y las mismas rutas de ajustes. La comprobación de configuración exige un mensaje de texto `OK`, con punto final opcional. El horario se lee de los ajustes de agenda y el inventario de la base existente de PET. Las acciones autenticadas `botInfo` y `setBotInfo` admiten `promotions` y `policies` como textos públicos opcionales. Las aplicaciones existentes pueden omitirlos al guardar sin borrar los valores configurados. No se requiere migración de almacenamiento. Las interfaces de instaladores y transporte siguen en `GUIA-TERMUX.md` y `central/MOBILE.md`.

Usar un directorio PET dedicado de QA y el actualizador `pet/upgrade-runtime.sh` desde el repositorio completo. Guardar primero el respaldo privado descrito en `CONTINUIDAD.md`. Verificar la API y el contenido de agenda en el candidato antes de conectar WhatsApp. Para revertir el cambio de código, crear un commit de reversión en esta rama y regenerar el paquete. Si falla la actualización en el dispositivo, seguir la reversión del actualizador y cotejar los datos, la configuración y la vinculación del mismo negocio con el respaldo antes de reactivar el servicio.

```sh
npm ci --prefix server
npm test --prefix server
node --test server/installer/*test.cjs server/qa/*test.cjs server/commercial/*test.cjs central/*test.mjs central/cloudflare/*test.mjs central/mobile-qa/*test.cjs pet/*test.cjs pet/*test.mjs server/qa/autonomous-lab/*.test.cjs ios/autoconnect/test.mjs
bash server/qa/runtime-smoke.sh
bash pet/autonomous-upgrade-test.sh
bash server/installer/upgrade-integrity-test.sh
bash server/installer/supervisor-ready-test.sh
bash server/installer/identity-test.sh
npm ci --prefix central/mobile-qa
node central/mobile-qa/worker-test.mjs central/cloudflare pet
bash central/mobile-qa/e2e.sh . --isolated
```
