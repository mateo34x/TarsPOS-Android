# Central universal 0.0.17 — candidato de actualización
Base: Central 0.0.16 (92c5e6c); incorpora registro, activación y supervisión multiproducto de PET. Conserva el agente POS y control adaptativo. El Worker, binding CENTRAL, clase CentralStore, migración v1, nombre del objeto y tabla registry no cambian. Los registros antiguos sin product son POS.
## Antes de activar
- Confirmar CI Linux e IPA Central; guardar identificador de versión activa de Cloudflare y verificar negocios existentes.
- Ensayar con Worker y Durable Object independientes, con secreto administrativo propio y sin token de Cloudflare. Nunca reutilizar credenciales de producción en laboratorio.
- Mantener TARS_CF_PET_READY sin habilitar y TARS_CF_VALIDATED_PRODUCTS vacío/no definido. No cambiar TARS_CF_PRIVATE_READY ni las redes POS existentes.
- Desplegar solo en el Worker existente y su mismo binding tras confirmar nombre y configuración; no crear ni borrar el Durable Object de producción. keep_vars=true conserva variables y los secretos no se rotan por este cambio. No desplegar una rama de laboratorio sobre producción.
- Confirmar /health 0.0.17, listado POS y estados, crear un PET de prueba, activar desde servidor PET, confirmar telemetría y bloqueo de token remoto. Si hay fallo, dejar de crear registros; rollback de código no restaura datos y una versión antigua no entiende registros PET, por lo que debe planificarse recuperación antes de altas reales.
- Acceso remoto PET requiere ensayo real de dos identidades WARP y dos vnets, aislamiento de puertos 8766/8866, Wi-Fi y datos móviles. No habilitar flag hasta validación; no cambiar reglas globales a ciegas.

## Despliegue 0.0.17
Código candidato validado en CI (afa6008). Disparo de despliegue mediante integración Git de Cloudflare; sin cambios de código, configuración, secretos, rutas ni migraciones. Confirmar versión y supervisión POS antes de registrar PET. Mantener acceso privado PET desactivado.

## 0.0.18 piloto privado PET
TARS_CF_PET_PILOT_ID permite un único negocio PET por UUID exacto, manteniendo TARS_CF_PET_READY desactivado. Configurar solo tras revisar Gateway, identidad WARP, split tunnel y políticas existentes; usar un negocio de prueba y una cuenta autorizada distinta. No autoriza otros negocios PET ni sustituye las verificaciones de /32, TCP/8866 y políticas Access. Central permite copiar el ID del negocio desde la tarjeta de acceso pendiente. Probar denegación cruzada POS/PET, otros puertos, Wi-Fi y datos móviles antes de operar con datos reales. Eliminar la variable bloquea nuevos aprovisionamientos y entrega de tokens, pero NO revoca túneles/rutas ya creados: deshabilitar ruta y detener conector para retirar acceso. No modificar TARS_CF_PRIVATE_READY ni recursos POS.

## Disparo de despliegue 0.0.18
Candidato 409bd82 validado en CI. Commit exclusivamente documental para iniciar Workers Builds tras seleccionar la rama de producción central-pet-private-v018. No altera código, credenciales, rutas, migraciones ni autorizaciones.

Segundo disparo de Workers Builds tras confirmación de guardado de rama de producción y Build command vacío. Sin cambios funcionales.
