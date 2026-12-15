package com.tars.pos;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.widget.LinearLayout;
import android.widget.Toast;

/** Offline, version-pinned setup guide. Never executes installation or deletes business data. */
final class InstallGuidePage extends InstallerPage {
    InstallGuidePage(MainActivity activity){
        super(activity,"Instalación y conexión · TARS PET",activity::closeInstallerPage);
        body.addView(activity.text("Guía incluida · 0.0.9 · servidor a3e85c9",14,activity.MUTED,true));
        section("1 · Preparar Android","Instala y abre Termux y Termux:Boot de la misma fuente. Configura batería sin restricciones e inicio automático. Para imprimir instala también Termux:API de la misma fuente. No borres Termux de un negocio existente.",null,null);
        section("2 · Permiso de Termux","Ejecuta este comando en Termux. Concede Run commands in Termux solo a TARS cuando Android lo solicite.","Copiar permiso","mkdir -p ~/.termux && (touch ~/.termux/termux.properties && sed -i '/^[[:space:]]*allow-external-apps[[:space:]]*=/d' ~/.termux/termux.properties && printf '\\nallow-external-apps = true\\n' >> ~/.termux/termux.properties) && termux-reload-settings");
        section("3 · Instalación nueva","Solo para un Android sin PET instalado. Descarga el servidor con Caja, Clientes e Historial incluidos; agente 0.0.7-PET. Introduce nombre y dirección. Responde n a configurar iPhone por Wi-Fi para hacerlo desde la app. Si ya hay una instalación, se detiene.","Copiar instalación nueva","(set -e; if [ -e ~/.tars-pet ] || [ -e ~/TARS-Pet ]; then echo 'Ya existe una instalación o descarga. Usa Reanudar o soporte; no borres datos.'; exit 1; fi; pkg update -y; pkg install git -y; git clone --branch pet-management-v008 --single-branch https://github.com/mateo34x/TarsPOS-Android.git ~/TARS-Pet; git -C ~/TARS-Pet checkout --detach a3e85c9d7cdb33c5b7f1504ae51857f1d1d447dc; bash ~/TARS-Pet/pet/install.sh)");
        section("Actualizar PET existente","Respalda y actualiza el servidor compatible sin borrar citas, WhatsApp, Central ni TLS. El servicio se reinicia brevemente.","Copiar actualización","(set -e; test -f ~/.tars-pet/pet-mode; pkg install git -y; d=$(mktemp -d ~/TARS-Pet-Update.XXXXXX); git clone --branch pet-management-v008 --single-branch https://github.com/mateo34x/TarsPOS-Android.git \"$d\"; git -C \"$d\" checkout --detach a3e85c9d7cdb33c5b7f1504ae51857f1d1d447dc; bash \"$d/pet/upgrade-runtime.sh\"; echo \"Actualización correcta. Guarda la ruta $d para preparar la impresora.\")");
        section("Preparar impresora USB","Instala Termux:API y copia este comando al Android servidor si no preparaste el controlador durante la instalación. Después Control del servidor > Comprobar impresora > Imprimir prueba USB.","Copiar preparación USB","(set -e; test -f ~/.tars-pet/pet-mode; pkg install git -y; d=$(mktemp -d ~/TARS-Pet-Printer.XXXXXX); git clone --branch pet-management-v008 --single-branch https://github.com/mateo34x/TarsPOS-Android.git \"$d\"; git -C \"$d\" checkout --detach a3e85c9d7cdb33c5b7f1504ae51857f1d1d447dc; bash \"$d/pet/prepare-printer.sh\")");
        section("Reanudar instalación interrumpida","Solo para esta misma versión y carpeta. No es un actualizador ni un restablecimiento. Si ya hay citas reales, respalda antes y consulta soporte si falla.","Copiar reanudación","([ -d ~/TARS-Pet/.git ] && [ \"$(git -C ~/TARS-Pet rev-parse HEAD)\" = \"a3e85c9d7cdb33c5b7f1504ae51857f1d1d447dc\" ] && [ -z \"$(git -C ~/TARS-Pet status --porcelain --untracked-files=no)\" ] && bash ~/TARS-Pet/pet/install.sh)");
        section("4 · Conectar Android","Abre TARS PET e introduce 127.0.0.1 y la clave individual que muestra Termux. No compartas las claves.",null,null);
        section("5 · Central y WhatsApp","En Control del servidor vincula Central con código de negocio PET; después WhatsApp con su número y código. No reutilices códigos ni la cuenta de WhatsApp de POS. No hay comandos adicionales.",null,null);
        section("6 · Wi-Fi local","En Android: Configuración técnica > Habilitar acceso por Wi-Fi. Si falla el asistente, ejecuta la alternativa con el servidor actualizado y responde s a configurar iPhone por Wi-Fi local con TLS; introduce la IP del servidor. No borres los datos.","Copiar alternativa Wi-Fi","(set -e; test -f ~/.tars-pet/pet-mode; pkg install git -y; d=$(mktemp -d ~/TARS-Pet-Local.XXXXXX); git clone --branch pet-management-v008 --single-branch https://github.com/mateo34x/TarsPOS-Android.git \"$d\"; git -C \"$d\" checkout --detach a3e85c9d7cdb33c5b7f1504ae51857f1d1d447dc; bash \"$d/pet/install.sh\")");
        section("7 · Conectar otro dispositivo","En la misma Wi-Fi utiliza URL https://IP-del-servidor:8866, huella SHA-256 y clave HTTPS. Reserva IP en el router. Prueba sin Cloudflare One y concede Red local en iOS.",null,null);
        section("8 · Acceso remoto opcional","Solo para negocios PET con ruta preparada en Central, después de validar la red privada e identidad. Requiere HTTPS local y cloudflared instalado. Requiere ruta autorizada en Central. No compartas tokens. Prueba con Cloudflare One desde datos móviles.","Copiar configuración remota","(set -e; test -f ~/.tars-pet/pet-mode; pkg install git cloudflared -y; d=$(mktemp -d ~/TARS-Pet-Remote.XXXXXX); git clone --branch pet-management-v008 --single-branch https://github.com/mateo34x/TarsPOS-Android.git \"$d\"; git -C \"$d\" checkout --detach a3e85c9d7cdb33c5b7f1504ae51857f1d1d447dc; bash \"$d/pet/remote-setup.sh\")");
        section("9 · Diagnóstico","Consulta servicios sin mostrar claves. TLS y túnel pueden no existir aún. Comprueba agenda en modo Pruebas, WhatsApp, servicios, horarios y reinicio físico antes de activar el bot real.","Copiar diagnóstico","sv status tars-pet-runtime tars-pet-control tars-pet-tls tars-pet-tunnel tars-pet-central-agent");
    }
    private void section(String title,String description,String label,String command){
        LinearLayout.LayoutParams position=new LinearLayout.LayoutParams(-1,-2);position.topMargin=activity.dp(12);
        LinearLayout card=activity.cardInto(body,activity.PANEL,position,null);
        card.addView(activity.text(title,17,activity.INK,true));
        card.addView(activity.text(description,14,activity.MUTED,false));
        if(command!=null){
            card.addView(activity.control(label,()->{
                ClipboardManager clipboard=(ClipboardManager)activity.getSystemService(Context.CLIPBOARD_SERVICE);
                if(clipboard!=null){clipboard.setPrimaryClip(ClipData.newPlainText("TARS PET · "+label,command));Toast.makeText(activity,"Comando copiado. Pégalo en Termux del Android servidor.",Toast.LENGTH_LONG).show();}
            }));
        }
    }
}
