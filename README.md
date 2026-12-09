# TARS POS Android 0.0.1
Aplicación nativa Java, Android 6+, API local de solo lectura compatible con el esquema de TARS V3.1.2. No modifica el bot ni su base. No incluye chats, impresión activa, edición de pedidos ni gestión de usuarios. La API solo escucha en el mismo dispositivo. La clave se mantiene en memoria en la app. No confundir disponibilidad de API con conexión de WhatsApp.

## Termux
Extrae el ZIP. En una sesión adicional, ejecuta `node server/server.js` desde la carpeta extraída. Mantén TARS y la API activos. La API lee `~/TarsXWhatsapp/TarsPOS/data-pos/orders.json`. Si usas otra ruta, establece `TARS_DIR`. Copia la clave mostrada en la app; no la compartas. No publiques `.tars-app-key` ni datos del bot.

## APK
Sube el contenido del proyecto (incluida .github) a un repositorio GitHub privado. En Actions > Build Android APK > Run workflow, descarga el artifact TARS-POS-Android-0.0.1, extrae app-debug.apk e instálalo en el Redmi. Es una compilación de desarrollo, no de Play Store. Abre la app e introduce la clave. Actualiza cada 4 segundos mientras está visible. Las pruebas se excluyen de todas las vistas.
