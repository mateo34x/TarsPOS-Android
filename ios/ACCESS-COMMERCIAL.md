# Acceso comercial — Build 6 (candidato, no desplegado)

Mantener Tailscale como respaldo. AutoConnect workers.dev sigue exclusivamente TEST aislado. El acceso nuevo requiere dominio propio, túnel nombrado y Access; no Quick Tunnel. No publicar 8766 directamente en Internet. No cambiar el servidor activo durante preparación.

1. Crear aplicación Access self-hosted para todo el hostname comercial. Crear service token individual por dispositivo, con vencimiento, política Service Auth exclusivamente para ese token, sin Bypass ni políticas públicas. Guardar ID y secreto fuera de GitHub. https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/
2. Crear túnel nombrado, actualizar cloudflared a versión soportada y configurar hostname hacia API local primero en ensayo aislado. Habilitar Protect with Access con teamName y audTag correctos: cloudflared debe verificar JWT antes de reenviar. https://developers.cloudflare.com/tunnel/reference/origin-parameters/ . Sin entrada pública alternativa ni noTLSVerify.
3. Crear clave individual TARS de ensayo con access.js crear. No reutilizar PUBLISH_KEY, clave piloto ni clave Android.
4. Antes de usar datos reales probar GET con clave API válida sin Access, Access inválido, Access válido con clave API inválida y ambas válidas: las primeras dos rechazadas por Access, la tercera por TARS, la cuarta JSON commercial en TEST. No POST ni cobros. Verificar origen alternativo, renovación, revocación de cada token, otra red y cierre de sesión. HTTP 200 no demuestra protección; mantener cerrado si falla algo.
5. Ajustes iOS: Cloudflare Access comercial, https://dominio-propio, clave individual y dos campos Access. Keychain ligado a hostname; sin redirecciones. Inicia TEST y ofrece REAL tras respuesta commercial correcta. TEST comercial usa base comercial: no usar comprobantes reales para ensayos.
6. Solo con autorización y ventana de prueba conectar al servidor comercial único. Validar Android, ACL, caja/WhatsApp/impresión, revocación y rollback. No duplicar Baileys. No cambiar binding sin comprobar Android. Detener únicamente túnel nuevo ante problemas.

La app no puede verificar ausencia de reglas Bypass. TLS termina en Cloudflare. No se ha creado dominio, túnel, Access ni tokens. Prueba física pendiente.

## Configuración operativa desde el Android

Desde el navegador, abre Zero Trust → Networks → Tunnels. Crea un túnel nombrado, instala su conector con una versión compatible de cloudflared y asigna un hostname del dominio que ya administras en Cloudflare. En la ruta publicada configura el origen del ensayo, inicialmente loopback. Crea la aplicación **Self-hosted** para todo ese hostname y una política **Service Auth** limitada a los tokens individuales. Protege la administración de Cloudflare con MFA. Copia `teamName` y `audTag` al ajuste **Protect with Access** del origen y aplica los controles del punto 4 antes de conectar cualquier dato comercial. Si el servidor está ligado a Tailscale, valida el origen privado alcanzable por el conector y el acceso de la APK en esa topología.

El servicio native usa dos controles independientes. Access autentica el dispositivo mediante su service token y TARS aplica la clave de API revocable. El service token de Access es autenticación de máquina; MFA identifica a la persona que administra Cloudflare. Nunca compartas ID/secreto de Access o la clave API entre teléfonos o entornos. Usa el almacén privado de Termux para el token del conector. Evita ponerlo como argumento visible o en el historial, y usa archivo de token y permisos 0600 donde la versión de cloudflared lo admita. Para revocar un teléfono, revoca ambos accesos de ese teléfono y comprueba 401/403 y cierre del socket.

### Sin dominio

- Tailscale privado con ACL sobre el puerto comercial existente es la ruta disponible para evaluar sin adquirir dominio. Verifica elegibilidad y límites del plan aplicable al negocio. Evalúa soporte de conexiones entrantes en el Redmi antes de hacerlo permanente.
- Cloudflare permite acceso a redes privadas con WARP y túnel nombrado. Necesita dispositivos administrados, rutas y políticas privadas; requiere un ensayo y no sustituye de forma directa el perfil HTTPS público de la app. Si se mantiene la ruta Tailscale, evita superponer VPN en iOS.
- El Worker existente queda para el piloto. Quick Tunnels públicos quedan restringidos a datos ficticios. El servicio comercial no se publica en 8766.

[Hostnames publicados con Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/) · [Acceso de red privada](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/private-net/)
