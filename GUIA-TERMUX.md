# TARS POS · guía de validación en Termux

**Solo en un Android de prueba.** Esta revisión aún requiere validación en un teléfono físico. Los comandos de instalación y actualización son alternativas. Nunca borres la carpeta del negocio para reanudar.

## Obtener la revisión verificada

Usa Termux en su almacenamiento privado. Instala Termux:API y Termux:Boot de la misma fuente que Termux. Abre Termux:Boot una vez. No copies claves al chat.

```bash
pkg install git nodejs-lts termux-services termux-api openssl-tool coreutils util-linux tar curl -y
d="$(mktemp -d "$HOME/TARS-POS-QA.XXXXXX")" &&
git clone --single-branch --branch integration/pos-termux-20261217 https://github.com/mateo34x/TarsPOS-Android.git "$d" &&
git -C "$d" checkout --detach f5af4b22e075acdbf8d89f0e5a97070c191b0b7e &&
cd "$d" && git rev-parse HEAD
```

Continúa solo si la última línea coincide con `f5af4b22e075acdbf8d89f0e5a97070c191b0b7e`. Si existe un controlador USB, instala también clang, libusb y pkg-config antes de actualizar.

## Instalación limpia o reanudación

En la misma terminal, ejecuta `bash server/installer/setup-all.sh`. Para reanudar una preparación de esta revisión, vuelve a ejecutar ese comando desde la misma carpeta. Si hay una instalación anterior con datos, usa la actualización. No fuerces un segundo asistente ni retires bloqueos a mano.

El acceso del mismo Android usa 127.0.0.1 en el puerto 8766. Verifica el modo de prueba y deja WhatsApp sin vincular hasta disponer de un número de prueba. Elige local para usar el propio Android. Enter permite omitir la IP cuando se solicite.

## Actualizar un negocio de prueba existente

Conserva una copia privada independiente. No inicies la actualización con pedidos, citas, impresiones o vinculaciones en curso. Comprueba espacio libre para el respaldo y otra copia de las dependencias. Desde la revisión descargada, ejecuta `bash server/installer/upgrade.sh`. El directorio de ejecución es `~/.tars-pos-installer`.

Guarda la ruta exacta indicada por el actualizador dentro de `~/tars-respaldos`. En esa carpeta, ejecuta `sha256sum -c SHA256SUMS`. Los respaldos contienen credenciales. No los envíes ni los guardes en almacenamiento público. Si falla la recuperación conserva las carpetas indicadas. No extraigas el archivo sobre un servicio activo.

Compara los registros de prueba y la huella antes y después, comprueba que una clave ajena se rechace, reinicia el teléfono y verifica el supervisor. Si se pierde la sesión, no vuelvas a vincular ni borres credenciales antes de investigar el fallo.

## Solo datos móviles

La opción remota prepara la identidad sin Wi-Fi. Puede reutilizar el certificado y la clave existentes. No crea un dominio ni habilita el Worker. La opción automática todavía conserva el flujo anterior y no hace conmutación móvil nativa.

La [prueba reproducible del canal](central/MOBILE.md) usa un Worker local. Para validar en campo se requiere un Worker separado, el agente saliente habilitado y clientes nativos compatibles. No usar la URL de equipo de Access como dirección de la API. No abrir puertos en Internet.

Cuando estén disponibles los clientes, desactiva Wi-Fi en ambos equipos, usa operadores distintos, verifica la huella antes de enviar la clave y consulta el negocio en modo de prueba. Desconecta Internet, reconecta y comprueba que la sesión se conserva. Repite al alternar Wi-Fi y datos. Registra tiempos y confirma que no se duplican operaciones. No dar por aprobada la prueba con solo una señal de Central.
