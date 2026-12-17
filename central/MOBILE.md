# Transporte móvil de integración

**Actualización del 17 de diciembre.** Para las aplicaciones móviles de prueba sigue [QA-MOVIL.md](QA-MOVIL.md). El canal de prueba usa un Worker independiente. El resto de este documento describe el prototipo anterior integrado en Central, que debe permanecer desactivado.

Deshabilitado de forma predeterminada. No desplegar en producción. No cambiar el Worker activo de Central. Las dos ramas tienen versiones distintas del registro de negocios. La de PET reconoce POS y PET. Antes de publicar hay que conciliarla con Central vigente y probar la conservación de registros.

El agente central/mobile-agent.cjs abre una conexión saliente WSS a la dirección HTTPS del registro existente. El Worker requiere TARS_MOBILE_ENABLED=true en un entorno de prueba. Cada flujo usa dos WebSockets y transporta TLS hasta Termux. Solo después de la negociación TLS se conecta al supervisor en 127.0.0.1, puerto 8766 o 8866 según el producto. No se abre un puerto de Internet ni se modifica WhatsApp. No se asignan subdominios del equipo Access.

El agente usa la configuración de Central, el certificado y la clave TLS existentes y .setup-iphone-key autorizada. El cliente deriva la credencial del canal con HMAC-SHA256 sobre el texto UTF-8 TARS/mobile/v1/ seguido del UUID, usando los 32 bytes de la clave individual. Envía el resultado hexadecimal en Authorization Bearer al abrir /v1/mobile/UUID/client mediante WSS. El agente registra solo el SHA-256 del texto hexadecimal derivado, junto con su propia autenticación en /agent. El cliente debe comprobar la huella y vigencia del certificado interior antes de enviar la clave individual a la API. El Worker transporta bytes cifrados. El agente consulta solo el puerto local fijo. Nunca reintentar automáticamente una escritura sin identificar su resultado.

## Reproducción en Linux aislado con Node 24

Desde la raíz de cada rama, con los puertos de prueba libres, ejecutar en una máquina sin instalaciones de clientes.

```sh
npm ci --prefix server/installer/runtime-deps --omit=dev --ignore-scripts --no-audit --no-fund
npm ci --prefix central/mobile-qa --ignore-scripts --no-audit --no-fund
node --test central/cloudflare/mobile-test.mjs
bash central/mobile-qa/e2e.sh .
```

La prueba genera certificados y negocios desechables. Comprueba la respuesta 401 y dos respuestas 200 con datos de prueba. El registro del Worker es efímero. No requiere una cuenta Cloudflare. El ensayo adicional worker-test.mjs recibe la carpeta central/cloudflare y el producto pos o pet.

## Validaciones pendientes

- Integración con Termux:Boot, cambio de red y reconexión con pérdida prolongada.
- Clientes nativos, botones de selección, comprobación de huella, concurrencia, rendimiento de fotos, Inbox y revocación durante sesiones abiertas.
- Evaluar cuotas, latencia, limitación de solicitudes y costes en un entorno Cloudflare autorizado. Cloudflare recomienda una ruta o dominio propio para producción crítica en lugar de workers.dev.
- No sustituir la ruta local verificada hasta superar las pruebas en los teléfonos físicos.

El modo remoto del asistente ejecuta server/installer/mobile-identity.sh. Si existe un certificado LAN, se usa sin sustituirlo. Si no existe, se genera un certificado privado para tars.invalid dentro del directorio del producto. Este nombre no se resuelve por DNS. La identidad usa el mismo archivo de clave individual del acceso iPhone. Una instalación que comienza solo con datos móviles todavía requiere conciliar la identidad si posteriormente incorpora un certificado LAN distinto. Un certificado incompleto o una clave revocada detienen la preparación. Repetir el asistente conserva los archivos válidos.
