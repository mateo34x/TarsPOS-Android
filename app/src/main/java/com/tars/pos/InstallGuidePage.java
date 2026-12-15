package com.tars.pos;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.widget.LinearLayout;
import android.widget.Toast;

/** Offline, version-pinned setup guide. Never executes installation or deletes business data. */
final class InstallGuidePage extends InstallerPage {
    InstallGuidePage(MainActivity activity){
        super(activity,"Instalación y conexión · TARS POS",activity::closeInstallerPage);
        body.addView(activity.text("Guía incluida · 1.0.4 · servidor 4c750ee",14,activity.MUTED,true));
        section("1 · Preparar Android","Instala y abre Termux, Termux:API y Termux:Boot de la misma fuente. Sin borrar datos, configura batería sin restricciones e inicio automático si está disponible.",null,null);
        section("2 · Permiso de Termux","Ejecuta este comando en Termux. Concede Run commands in Termux solo a TARS cuando Android lo pida.","Copiar permiso","mkdir -p ~/.termux && (touch ~/.termux/termux.properties && sed -i '/^[[:space:]]*allow-external-apps[[:space:]]*=/d' ~/.termux/termux.properties && printf '\\nallow-external-apps = true\\n' >> ~/.termux/termux.properties) && termux-reload-settings");
        section("3 · Instalación nueva","Solo para un Android sin POS instalado. Descarga la versión fija del servidor compatible con esta app. Nombre y dirección del negocio; WhatsApp ahora: n; copiar clave: s. Si ya existe una instalación, el comando se detiene.","Copiar instalación nueva","(set -e; if [ -e ~/.tars-pos-installer ] || [ -e ~/TARS-POS ]; then echo 'Ya existe una instalación o descarga. Usa Reanudar o soporte; no borres datos.'; exit 1; fi; pkg update -y; pkg install git -y; git clone --branch pos-design-mixed-v101 --single-branch https://github.com/mateo34x/TarsPOS-Android.git ~/TARS-POS; git -C ~/TARS-POS checkout --detach 4c750eeb3b82632260e9138f4055b474f54ea28e; bash ~/TARS-POS/server/installer/install.sh all)");
        section("Actualizar POS existente","Respalda y actualiza el servidor compatible sin borrar ventas, sesión ni claves. El servicio se reinicia brevemente.","Copiar actualización","(set -e; test -d ~/.tars-pos-installer; pkg install git -y; d=$(mktemp -d ~/TARS-POS-Update.XXXXXX); git clone --branch pos-design-mixed-v101 --single-branch https://github.com/mateo34x/TarsPOS-Android.git \"$d\"; git -C \"$d\" checkout --detach 4c750eeb3b82632260e9138f4055b474f54ea28e; bash \"$d/server/installer/upgrade.sh\")");
        section("Reanudar instalación interrumpida","Solo para una instalación incompleta de esta misma versión y carpeta. No es un actualizador ni un restablecimiento. Si ya hay datos reales, realiza un respaldo antes y consulta soporte si falla.","Copiar reanudación","([ -d ~/TARS-POS/.git ] && [ \"$(git -C ~/TARS-POS rev-parse HEAD)\" = \"4c750eeb3b82632260e9138f4055b474f54ea28e\" ] && [ -z \"$(git -C ~/TARS-POS status --porcelain --untracked-files=no)\" ] && bash ~/TARS-POS/server/installer/install.sh all)");
        section("4 · Conectar Android","Abre TARS POS e introduce 127.0.0.1 y la clave individual que muestra Termux. No compartas esa clave fuera del negocio.",null,null);
        section("5 · Central y WhatsApp","En Control del servidor vincula Central con el código del negocio POS; luego WhatsApp con su número y código. No necesitas comandos adicionales. No reutilices un código consumido ni una cuenta de otro negocio.",null,null);
        section("6 · Wi-Fi local","En el Android servidor, Configuración técnica > Habilitar acceso por Wi-Fi. Concede el permiso Termux. Si no funciona, usa este comando manual; conserva datos y claves. No necesita Cloudflare.","Copiar alternativa Wi-Fi","([ -d ~/TARS-POS/.git ] && [ \"$(git -C ~/TARS-POS rev-parse HEAD)\" = \"4c750eeb3b82632260e9138f4055b474f54ea28e\" ] && [ -z \"$(git -C ~/TARS-POS status --porcelain --untracked-files=no)\" ] && bash ~/TARS-POS/server/installer/setup-remote.sh --local)");
        section("7 · Conectar otro dispositivo","Misma Wi-Fi: URL https://IP-del-servidor:8766, huella SHA-256 y clave HTTPS. Reserva la IP en el router. Prueba con Cloudflare One apagado. En iPhone permite Red local.",null,null);
        section("8 · Acceso remoto opcional","Solo con negocio vinculado y acceso privado preparado en Central con IP reservada y correo autorizado. El comando configura el conector. Prueba con Cloudflare One desde datos móviles; no publiques puertos del router.","Copiar configuración remota","([ -d ~/TARS-POS/.git ] && [ \"$(git -C ~/TARS-POS rev-parse HEAD)\" = \"4c750eeb3b82632260e9138f4055b474f54ea28e\" ] && [ -z \"$(git -C ~/TARS-POS status --porcelain --untracked-files=no)\" ] && bash ~/TARS-POS/server/installer/setup-remote.sh --remote)");
        section("9 · Diagnóstico","Consulta los servicios sin mostrar las claves. Los servicios TLS o túnel pueden no existir si no habilitaste esas funciones. Comprueba modo Pruebas, WhatsApp, impresora y reinicio físico antes de operar.","Copiar diagnóstico","sv status tars-installer-pos tars-installer-control tars-private-tls tars-private-tunnel tars-central-agent");
    }
    private void section(String title,String description,String label,String command){
        LinearLayout.LayoutParams position=new LinearLayout.LayoutParams(-1,-2);position.topMargin=activity.dp(12);
        LinearLayout card=activity.cardInto(body,activity.PANEL,position,null);
        card.addView(activity.text(title,17,activity.INK,true));
        card.addView(activity.text(description,14,activity.MUTED,false));
        if(command!=null){
            card.addView(activity.control(label,()->{
                ClipboardManager clipboard=(ClipboardManager)activity.getSystemService(Context.CLIPBOARD_SERVICE);
                if(clipboard!=null){clipboard.setPrimaryClip(ClipData.newPlainText("TARS POS · "+label,command));Toast.makeText(activity,"Comando copiado. Pégalo en Termux del Android servidor.",Toast.LENGTH_LONG).show();}
            }));
        }
    }
}
