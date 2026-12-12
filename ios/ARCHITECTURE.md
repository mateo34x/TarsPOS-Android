# Interfaces reutilizables para TARS Pet

El candidato conserva la organización del producto y su contrato actual. Estas interfaces definen dónde extraer infraestructura al iniciar el proyecto separado.

| Componente | Interfaz actual y punto de separación |
| --- | --- |
| Transporte | `POS.makeRequest/request` reciben ruta, JSON y query; validan origen y mantienen sesión efímera sin redirecciones. Separar construcción/envío de las operaciones de Caja e Inbox. El directorio AutoConnect usa `endpoint-v1`, `proof-v1`, vencimiento y HMAC. Instanciar registro independiente por negocio o limitarlo a pilotos. |
| Autenticación | `Vault` guarda claves en Keychain por perfil. `AccessProfile` valida origen y encabezados. `access.js` resuelve y revoca la clave individual. Usar otro espacio Keychain, claves y política; no heredar roles WhatsApp como permisos API. |
| Sesión WhatsApp | `auth-store`, guardián de proceso y política de reconexión son infraestructura. Usar un directorio y cuenta de WhatsApp por negocio; mantener un dueño de la sesión. Catálogo, conversación, cotización y reglas comerciales quedan en adaptadores propios. |
| Notificaciones | `OperationalSnapshot.changes` compara proyecciones y `LocalNotifications` decide presentación. Adaptar los tipos de eventos al negocio. Un proveedor APNs futuro recibe solo categorías y metadatos operativos mínimos. |
| Caja y facturación | `PendingSale` persiste modo, origen, huella, ID y datos de alta. Mantener IDs idempotentes, transiciones y conciliación. El catálogo y el recibo de peluquería deberán definirse por separado. |
| Persistencia | El cliente conserva una solicitud incierta bajo protección del sistema. Backend conserva escritura serial, respaldo y restauración aislada. Dar a cada negocio raíz, esquema y respaldos propios. |
| Sincronización | HTTP paginado para proyecciones y WS para Inbox activo; el backend valida revisión al mutar. Crear proyecciones para citas y disponibilidad sin reutilizar datos de Arroz Paichin. |
| Diseño | SwiftUI `Panel`, `TagPill`, `PageHeader`, `EmptyPanel` y tokens de tema sirven como base. Personalizar tipos de dato, textos y navegación. |

## Decisión de notificaciones iOS

- **UserNotifications.** Build 7 entrega avisos locales detectados mientras la app está activa. Solicita permiso explícito y muestra únicamente textos fijos. El primer snapshot establece referencia y el cliente no conserva historial de alertas del servidor.
- **WebSocket y polling.** El Build 8 consume `/api/inbox/ws` en primer plano. HTTP sigue verificando dashboard y respalda Inbox si el socket no entrega proyección. La app suspende esas tareas al salir de primer plano. El aviso comercial autorizado por WhatsApp sigue siendo el respaldo fuera de la app.
- **APNs opcional.** Para activarlo en un perfil futuro se necesita una app con Push Notifications habilitado, un perfil de firma aprovisionado que autorice `aps-environment`, registro de dispositivo con APNs y un proveedor autenticado con clave o certificado de la cuenta Apple Developer. El proveedor debe registrar/revocar tokens por entorno y dispositivo, enviar carga genérica y reaccionar ante tokens caducados. No se introduce entitlement en la IPA para SideStore ni credenciales en el repositorio. La capacidad del perfil SideStore debe verificarse antes de ofrecer push.
- **BackgroundTasks.** iOS decide cuándo ejecutar tareas diferidas; no es un mecanismo de entrega inmediata ni de vigilancia continua. No se programan tareas periódicas para eludir la suspensión.

[Configurar notificaciones remotas](https://developer.apple.com/documentation/usernotifications/setting-up-a-remote-notification-server) · [Background Tasks](https://developer.apple.com/documentation/backgroundtasks)
