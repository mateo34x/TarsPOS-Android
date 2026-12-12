# Acceso comercial — Build 6 (candidato, no desplegado)

Mantener Tailscale como respaldo. AutoConnect workers.dev sigue exclusivamente TEST aislado. El acceso nuevo requiere dominio propio, túnel nombrado y Access; no Quick Tunnel. No publicar 8766 directamente en Internet. No cambiar el servidor activo durante preparación.

1. Crear aplicación Access self-hosted para todo el hostname comercial. Crear service token individual por dispositivo, con vencimiento, política Service Auth exclusivamente para ese token, sin Bypass ni políticas públicas. Guardar ID y secreto fuera de GitHub. https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/
2. Crear túnel nombrado, actualizar cloudflared a versión soportada y configurar hostname hacia API local primero en ensayo aislado. Habilitar Protect with Access con teamName y audTag correctos: cloudflared debe verificar JWT antes de reenviar. https://developers.cloudflare.com/tunnel/reference/origin-parameters/ . Sin entrada pública alternativa ni noTLSVerify.
3. Crear clave individual TARS de ensayo con access.js crear. No reutilizar PUBLISH_KEY, clave piloto ni clave Android.
4. Antes de usar datos reales probar GET con clave API válida sin Access, Access inválido, Access válido con clave API inválida y ambas válidas: las primeras dos rechazadas por Access, la tercera por TARS, la cuarta JSON commercial en TEST. No POST ni cobros. Verificar origen alternativo, renovación, revocación de cada token, otra red y cierre de sesión. HTTP 200 no demuestra protección; mantener cerrado si falla algo.
5. Ajustes iOS: Cloudflare Access comercial, https://dominio-propio, clave individual y dos campos Access. Keychain ligado a hostname; sin redirecciones. Inicia TEST y ofrece REAL tras respuesta commercial correcta. TEST comercial usa base comercial: no usar comprobantes reales para ensayos.
6. Solo con autorización y ventana de prueba conectar al servidor comercial único. Validar Android, ACL, caja/WhatsApp/impresión, revocación y rollback. No duplicar Baileys. No cambiar binding sin comprobar Android. Detener únicamente túnel nuevo ante problemas.

La app no puede verificar ausencia de reglas Bypass. TLS termina en Cloudflare. No se ha creado dominio, túnel, Access ni tokens. Prueba física pendiente.
