package com.tars.pos;
import android.widget.EditText;
import org.json.JSONObject;
final class PetMessagesPage extends InstallerPage {
    private EditText welcome,closing;
    PetMessagesPage(MainActivity activity){super(activity,"Mensajes de WhatsApp",activity::closeInstallerPage);body.addView(status);activity.button(body,"Consultar mensajes",this::load);}
    void load(){call("pet-agenda",activity.obj("action","messages"),value->{if(value==null)return;body.removeAllViews();
        body.addView(activity.text("Bienvenida",18,activity.INK,true));welcome=activity.assistedInput(body,"Mensaje de bienvenida",value.optString("welcome"),android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE);welcome.setSingleLine(false);welcome.setMinLines(3);
        body.addView(activity.text("Cierre de atención",18,activity.INK,true));closing=activity.assistedInput(body,"Mensaje de cierre",value.optString("closing"),android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE);closing.setSingleLine(false);closing.setMinLines(3);
        body.addView(activity.text("Se añade al confirmar, cerrar una solicitud o avisar que la mascota está lista.",13,activity.MUTED,false));body.addView(status);
        activity.button(body,"Guardar mensajes",()->{String a=welcome.getText().toString().trim(),b=closing.getText().toString().trim();if(a.isEmpty()||b.isEmpty()||a.length()>1000||b.length()>1000){status.setText("Cada mensaje debe tener 1–1000 caracteres.");return;}call("pet-agenda",activity.obj("action","setMessages","welcome",a,"closing",b),saved->{if(saved!=null)status.setText(saved.optString("message"));});});});}
}
