# Estado de integración · Intelligence POS

Base de integración verificada en GitHub: `e2a1d35` en `integration/pos-termux-20261217`. La primera revisión quedó en `3b2171b` ([PR 4](https://github.com/mateo34x/TarsPOS-Android/pull/4)).

| Área | Estado y evidencia |
| --- | --- |
| Catálogo y precios | El flujo activo de Intelligence lee el catálogo del negocio para consultas directas. La prueba `server/commercial/catalog-isolation-test.cjs` alterna dos negocios en el mismo proceso y consulta los cambios de cada catálogo. La sucursal que cambia precios conserva los slots históricos. |
| Contexto y permisos | Las consultas de horario leen el perfil guardado y las de estado se limitan a pedidos propios. La atención humana explícita usa el flujo de Inbox también si falla el proveedor. Se conservaron el motor de confirmación, la validación de pagos y los controles de deduplicación. |
| Proveedor | La comprobación de configuración exige la respuesta OK y registra fallos sin sustituir credenciales. Una rotación invalida la caché y descarta respuestas en curso de la configuración anterior. El enfriamiento por autenticación se libera al cambiar la credencial y el de cuota se conserva para la misma cuenta. Las pruebas aíslan el proveedor mediante una función fetch de prueba. |
| Conversaciones, contratos y concurrencia | `npm test --prefix server` superó 157 pruebas comerciales, junto con los chequeos del script. La suite Node combinada superó 130 pruebas. Incluyen regresiones comerciales, conversaciones con socket de prueba, persistencia, seguridad, carga WebSocket y cambios de pedido. |
| Termux e instalación | Los ensayos de reversión, integridad, supervisor e identidad pasan en Linux. El smoke test arranca el proceso real y verifica HTTP y rechazo de una clave ajena. |
| Transporte y clientes | El Worker aislado y el runtime real verificaron WSS y TLS interno, con rechazo de credenciales ajenas y caducadas, concurrencia y reconexión tras una interrupción. No hubo transporte por operador físico. Android integrado se revisa en `integration/tars-pos-design04-qa`. |
| Bloqueado | No hay un número ni sesión WhatsApp de QA autorizados en el entorno, ni credenciales de Workers AI de QA con presupuesto verificado. Falta validación con el proveedor real, conversaciones reales, Termux físico, impresora y operadores móviles. POS informa cuando faltan cantidades de inventario. La validación de extremo a extremo todavía requiere datos y operaciones autorizados de un negocio de QA. GitHub devuelve 404 para `mateo34x/TarsPOS` con el acceso conectado. |

Las consultas directas sobre promociones y condiciones comerciales leen el texto publicado por el negocio. Si falta, el asistente comunica que carece de información verificada. El caso forma parte de la suite automatizada y no habilita operaciones.

## Contratos, actualización y reversión

El proveedor sigue usando `~/.tars-intelligence/config.json`, Cloudflare Workers AI y las mismas rutas de ajustes. La prueba de configuración ahora exige un mensaje de texto `OK`, con punto final opcional. El perfil admite los campos públicos opcionales `promotions` y `policies` mediante la ruta autenticada de ajustes del negocio. Si se omiten en una actualización se conservan los valores previos. No se requiere migración de almacenamiento. Para interpretar el catálogo dentro del proceso Node, usar `createPOS(...).parseItems(...)` con la instancia del negocio. La función de módulo `parseItems` conserva el analizador del catálogo fijo. Los componentes instaladores y de transporte conservan sus puntos de integración y archivos.

Antes de instalar en QA, usar un directorio de negocio dedicado y guardar una copia privada según `GUIA-TERMUX.md`. Usar el repositorio completo y el actualizador POS descrito en `CONTINUIDAD.md`, partiendo de una instalación compatible. Probar la API y validar la restauración en la copia dedicada antes de cualquier prueba de WhatsApp. Para revertir los cambios de código en la rama de integración, crear un commit de reversión del cambio correspondiente y regenerar el paquete. Si falla la actualización en el dispositivo, aplicar el procedimiento de reversión del actualizador descrito en `CONTINUIDAD.md` y comprobar el servicio antes de repetir una operación incierta.

```sh
npm ci --prefix server
npm test --prefix server
node --test server/installer/*test.cjs server/qa/*test.cjs server/qa/mixed-payment-test.js server/commercial/*test.cjs central/*test.mjs central/cloudflare/*test.mjs central/mobile-qa/*test.cjs server/qa/autonomous-lab/*.test.cjs ios/autoconnect/test.mjs
bash server/qa/runtime-smoke.sh
bash server/installer/upgrade-test.sh
bash server/installer/upgrade-integrity-test.sh
bash server/installer/supervisor-ready-test.sh
bash server/installer/identity-test.sh
npm ci --prefix central/mobile-qa
node central/mobile-qa/worker-test.mjs central/cloudflare pos
bash central/mobile-qa/e2e.sh . --isolated
```
