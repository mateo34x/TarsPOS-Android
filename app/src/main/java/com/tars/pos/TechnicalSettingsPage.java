package com.tars.pos;

final class TechnicalSettingsPage extends InstallerPage {
    TechnicalSettingsPage(MainActivity activity){
        super(activity,"Configuración técnica",activity::closeInstallerPage);
        body.addView(activity.text("Instalación, conectividad y mantenimiento.",15,activity.MUTED,false));
        activity.addLocalNetworkCard(body,true);
        body.addView(activity.text("Laboratorio TARS Pet: no ejecutar instalador POS. Despliegue independiente pendiente.",13,activity.PALE,false));
        activity.connectionCard(body,"Control del servidor","Estado, diagnóstico y reinicio",R.drawable.ic_settings,activity::serverControl);
        activity.connectionCard(body,"Conexión privada HTTPS","Certificado, huella y acceso desde otro dispositivo",R.drawable.ic_store,activity::privateConnection);
        body.addView(activity.text("Las herramientas de soporte siguen disponibles sin conexión. El control del servidor requiere una clave válida.",13,activity.MUTED,false));
    }
}
