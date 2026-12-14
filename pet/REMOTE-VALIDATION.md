# TARS Pet — aceptación del acceso privado
Estado inicial: NO HABILITADO. No cambiar TARS_CF_PET_READY ni desplegar Worker desde este procedimiento.
Las pruebas de Node verifican controles de aplicación, no la red real de Cloudflare.
`node --test pet/remote-gate-test.mjs`

## Validación de red (entorno de pruebas independiente)
- Registrar un Pet y un POS de laboratorio, con datos ficticios y dos identidades distintas. No usar claves ni sesiones reales.
- Verificar redes virtuales no predeterminadas distintas y rutas /32 asociadas exclusivamente al túnel correspondiente. Verificar el puerto TCP exacto (Pet 8866, POS 8766).
- Revisar políticas Access y Gateway, perfiles WARP, split tunnels y selección de red virtual. No editar reglas globales de producción.
- Probar por separado en Wi-Fi y datos móviles, con WARP activo y con WARP desactivado. Mantener TLS y huella válidos; no aceptar certificados desconocidos.
- Registrar cada resultado (hora, red seleccionada, identidad de laboratorio, puerto, resultado de transporte y resultado de autenticación). No registrar tokens, fotos, teléfonos ni credenciales.
- Si dos servicios comparten IPv4, repetir todas las pruebas seleccionando cada vnet: la identidad autorizada Pet solo debe alcanzar 8866 en la red Pet; POS solo 8766 en la red POS. Las identidades cruzadas, otros puertos y acceso desde Internet público deben quedar bloqueados.
- Comprobar que Central sigue actualizando ambos estados y que las rutas POS existentes funcionan antes y después. Repetir después de reiniciar los conectores y cambiar entre Wi-Fi/datos.
- Si hay cualquier permiso cruzado, error de TLS, cambio de estado POS o resultado ambiguo: detener, mantener Pet deshabilitado y no modificar reglas globales.
- Aprobación posterior explícita antes de habilitar producción. PET_EDGE_READY no equivale a aceptación del acceso privado.
