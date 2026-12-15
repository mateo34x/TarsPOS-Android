package com.tars.pos;

final class TechnicalSettingsPage extends InstallerPage {
    TechnicalSettingsPage(MainActivity activity){
        super(activity,"Configuración técnica",activity::closeInstallerPage);
        body.addView(activity.text("Instalación, conectividad y mantenimiento.",15,activity.MUTED,false));
        activity.addLocalNetworkCard(body,true);
        activity.connectionCard(body,"Instalación y conexión","Guía completa · copiar comandos",R.drawable.ic_add,activity::installerGuide);
        activity.connectionCard(body,"Control del servidor","Estado, diagnóstico y reinicio",R.drawable.ic_settings,activity::serverControl);
        activity.connectionCard(body,"Habilitar acceso por Wi-Fi","Solo en el Android servidor · sin VPN ni correo",R.drawable.ic_nav_wifi,activity::setupLocalWifi);
        activity.connectionCard(body,"Habilitar acceso remoto","Ruta privada preparada en Central · Cloudflare",R.drawable.ic_server_link,activity::setupRemoteWifi);
        activity.connectionCard(body,"Conexión privada HTTPS","Certificado, huella y acceso desde otro dispositivo",R.drawable.ic_store,activity::privateConnection);
        body.addView(activity.text("Las herramientas de soporte siguen disponibles sin conexión. El control del servidor requiere una clave válida.",13,activity.MUTED,false));
    }
}
