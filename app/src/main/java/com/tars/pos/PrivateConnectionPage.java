package com.tars.pos;

import android.text.InputType;
import android.widget.EditText;
import android.widget.TextView;
import org.json.JSONObject;

final class PrivateConnectionPage extends InstallerPage {
    private final EditText origin, fingerprint, password, certificate;
    private final TextView result;
    private MainActivity.ApiSession verified;
    private boolean checking,mobile;
    private String localURL="",remoteURL="";

    PrivateConnectionPage(MainActivity activity){
        super(activity,"Conexión privada HTTPS",activity::closeInstallerPage);
        body.addView(activity.text("Conéctate a un servidor autorizado por Wi-Fi local sin VPN, o desde otra red con acceso remoto habilitado.",15,activity.MUTED,false));
        activity.addLocalNetworkCard(body,true);
        android.widget.LinearLayout.LayoutParams cardPosition=new android.widget.LinearLayout.LayoutParams(-1,-2);cardPosition.topMargin=activity.dp(12);cardPosition.bottomMargin=activity.dp(12);
        android.widget.LinearLayout form=activity.cardInto(body,activity.PANEL,cardPosition,null);
        form.addView(activity.text("Datos de conexión",18,activity.INK,true));
        origin=activity.assistedInput(form,"URL HTTPS local o móvil",session.host.startsWith("https://")?session.host:"",
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        mobile=true;
        if(mobile)remoteURL=session.host;else localURL=origin.getText().toString();
        android.widget.LinearLayout modes=new android.widget.LinearLayout(activity);
        form.addView(modes);
        for(boolean remote:new boolean[]{false,true}){
            android.view.View button=activity.control(remote?"Datos móviles":"Local",()->{
                if(checking||mobile==remote)return;
                if(mobile)remoteURL=origin.getText().toString();else localURL=origin.getText().toString();
                mobile=remote;verified=null;origin.setText(mobile?remoteURL:localURL);
                status.setText(mobile?"Pega la URL móvil del negocio de prueba.":"Usa la URL HTTPS de la red local.");
            });
            modes.addView(button,new android.widget.LinearLayout.LayoutParams(0,-2,1));
        }
        fingerprint=activity.assistedInput(form,"Huella SHA-256 del Android servidor",session.pin,InputType.TYPE_CLASS_TEXT);
        password=activity.assistedInput(form,"Clave individual de acceso","",InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        certificate=new com.google.android.material.textfield.TextInputEditText(activity);
        certificate.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        certificate.setMinLines(2);
        form.addView(activity.field("Certificado PEM (opcional)",certificate));
        body.addView(activity.text("Copia el certificado o la huella desde Termux. Ambos deben coincidir si se proporcionan.",14,activity.MUTED,false));
        com.google.android.material.button.MaterialButton probeButton=activity.control("Probar conectividad",this::probe);
        probeButton.setBackgroundTintList(android.content.res.ColorStateList.valueOf(activity.PANEL));probeButton.setTextColor(activity.PALE);probeButton.setStrokeWidth(activity.dp(1));probeButton.setStrokeColor(android.content.res.ColorStateList.valueOf(activity.PALE));
        android.widget.LinearLayout.LayoutParams probePosition=new android.widget.LinearLayout.LayoutParams(-1,activity.dp(52));probePosition.bottomMargin=activity.dp(10);body.addView(probeButton,probePosition);
        activity.button(body,"Guardar y conectar",this::save);
        result=activity.text("",15,activity.INK,false);body.addView(result);
        body.addView(status);
    }

    private MainActivity.ApiSession candidate()throws Exception{
        String url=origin.getText().toString().trim();
        String pin=ServerEndpoint.normalizePin(fingerprint.getText().toString());
        String pem=certificate.getText().toString().trim();
        if(!pem.isEmpty()){
            String fromCertificate=ServerEndpoint.certificatePin(pem);
            if(!pin.isEmpty()&&!pin.equals(fromCertificate))throw new IllegalArgumentException("La huella y el certificado no coinciden.");
            pin=fromCertificate;
        }
        if(mobile&&(!MobileTunnel.matches(url)||!url.startsWith("https://tars-mobile-qa.mateo15rg.workers.dev/v1/mobile/")))throw new IllegalArgumentException("La URL no corresponde al tipo de conexión.");
        if(!mobile&&MobileTunnel.matches(url))throw new IllegalArgumentException("La URL no corresponde al tipo de conexión.");
        ServerEndpoint endpoint=ServerEndpoint.parse(url,pin);
        String key=password.getText().toString().trim();
        if(key.isEmpty()&&!pin.isEmpty()&&pin.equals(session.pin))key=session.key;
        if(endpoint==null||!endpoint.encrypted()||!key.matches("[a-f0-9]{64}"))
            throw new IllegalArgumentException("Revisa la URL privada, la huella y la clave individual.");
        return new MainActivity.ApiSession(endpoint.origin,key,pin,session.test,session.epoch);
    }

    private void probe(){
        if(checking)return;
        final MainActivity.ApiSession input;
        try{input=candidate();}
        catch(Exception error){status.setText(error.getMessage());return;}
        checking=true;verified=null;status.setText("Comprobando certificado y API…");
        new Thread(()->{
            JSONObject state=null;
            try{state=activity.request("server-control",null,input);}
            catch(Exception ignored){}
            JSONObject snapshot=state;
            activity.runOnUiThread(()->{
                checking=false;
                if(!active())return;
                if(snapshot==null||!snapshot.has("running")||!"qa".equals(snapshot.optString("environment"))||!"pos".equals(snapshot.optString("product"))){
                    result.setText("");
                    status.setText("Conexión privada no confirmada. Revisa la ruta, el certificado y la clave.");
                    return;
                }
                verified=input;status.setText("Certificado y acceso verificados.");
                JSONObject tunnel=snapshot.optJSONObject("tunnel");
                result.setText("Supervisor accesible · API "+(snapshot.optBoolean("api")?"activa":"detenida")+
                    (mobile?"\nDatos móviles · canal cifrado":"\nConector Cloudflare: "+connector(tunnel)));
            });
        },"tars-private-probe").start();
    }

    private static String connector(JSONObject state){
        if(state==null)return "no disponible";
        String edge=state.optString("edge");
        if("connected".equals(edge))return "conectado a Cloudflare";
        if("disconnected".equals(edge))return "sin conexión al borde";
        switch(state.optString("connector")){
            case "running":return "proceso en ejecución";
            case "stopped":return "detenido";
            case "not_configured":return "sin configurar";
            default:return "no disponible";
        }
    }

    private void save(){
        try{
            MainActivity.ApiSession profile=candidate();
            if(verified==null||!profile.host.equals(verified.host)||!profile.key.equals(verified.key)||!profile.pin.equals(verified.pin)){
                status.setText("Prueba esta configuración antes de guardarla.");return;
            }
            activity.applyPrivate(profile);
        }catch(Exception error){status.setText("No se pudo guardar el acceso privado.");}
    }
}
