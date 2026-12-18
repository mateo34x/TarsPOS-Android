# Estado de integración · TARS POS Android Design Lab 04

La referencia aprobada es `f35accf`. La base funcional es `e2a1d35` (1.0.14, compilación 45). La integración se inició en `cce49ad` y la navegación y el FAB se corrigieron en `e14fa68` y la prueba completa de interfaz se ejecutó sobre `2974d6a`. El candidato está en el [PR 6](https://github.com/mateo34x/TarsPOS-Android/pull/6).

| Entrega | Estado |
| --- | --- |
| Diseño Android | Integrados los recursos de Lab 04, TarsDesign, tablero, tarjetas, filtros, navegación, grupos de ajustes, FAB y editor. |
| Datos y operaciones | Se usa el API comercial existente con revisión de catálogo. El servidor confirma altas, cambios y bajas. Los archivos de fotos permanecen en el dispositivo, asociados al índice de versión y a la clave de acceso sin guardar la clave en el registro de fotos. No se incorporaron los datos de demostración del laboratorio a la APK. |
| Acceso y conectividad | La conexión y la IP quedan en la pantalla de acceso y en los ajustes técnicos. Se conserva la ruta HTTP o TLS de `ServerEndpoint.transport`, según el perfil. |
| Compilación | `assembleDebug`, `testDebugUnitTest` y `lintDebug` completados localmente con SDK 35 y Gradle 8.9. Hubo 21 pruebas unitarias superadas y 0 errores de lint, con 80 advertencias. La APK de CI conserva `com.tars.pos.installer`, versión 1.0.14, código 45 y API mínima 23. |
| Capturas y validación de interfaz | [Ejecución 50217279721](https://github.com/mateo34x/TarsPOS-Android/actions/runs/50217279721) superada en Android 35 con API comercial y datos de un negocio aislado. Verificó login, ocultación de la IP, alta persistida, selección de foto con el selector del sistema, persistencia privada como JPEG, FAB al desplazar y una columna a 320 dp sin salir del catálogo al cambiar el tamaño. |
| Comparación con Lab 04 | Se ejecutó la APK de referencia `f35accf` en el mismo emulador y se capturaron su inicio, catálogo y editor. Se cotejaron los estilos, la navegación, las tarjetas y el editor con la app integrada. El FAB de la integración tiene espacio reservado para evitar que tape los botones de producto. |
| Intelligence POS y PET | Revisiones separadas en los PR 4 y 5 de este repositorio. Las pruebas con el proveedor real, una sesión WhatsApp de QA y dispositivos Termux quedan pendientes. Se confirmó que la sesión carece de un entorno autorizado para validarlos. La impresión física, la conexión entre operadores y el recorrido completo de caja en un teléfono físico también quedan pendientes. |

## Instalación, actualización y reversión

Compilar con SDK Android 35, herramientas 35.0.0, Java 17 o compatible y Gradle 8.9.

```sh
gradle :app:assembleDebug :app:testDebugUnitTest :app:lintDebug --no-daemon
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Usar un dispositivo de QA y un negocio aislado. El identificador es `com.tars.pos.installer`. Si la firma de la aplicación presente no coincide, usar otro dispositivo o perfil de QA para conservar las preferencias y claves existentes. Para volver a la compilación previa, usar su APK de QA con la misma firma o compilar el commit anterior con la misma clave de QA. La instalación anterior debe recuperar la conectividad mediante el perfil guardado. Las fotografías se guardan en el espacio privado de la aplicación. Exportar datos de prueba por los mecanismos existentes antes de una reinstalación que borre los datos de la app.

La APK producida en la ejecución 50217279721 tiene SHA-256 `c91b664f1f9d9bb22455b684daddbd63fc91162cd233f29907cd8a1a85540345`.

El API mantiene el cuerpo y la revisión de `POST /api/action` para catálogo y el contrato de `GET /api/dashboard`. La integración reutiliza los instaladores y la configuración de transporte de la base. No requiere migración del servidor.
