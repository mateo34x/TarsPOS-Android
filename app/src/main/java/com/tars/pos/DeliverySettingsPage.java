package com.tars.pos;

import android.text.InputType;
import android.widget.CheckBox;
import android.widget.EditText;
import java.util.LinkedHashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

final class DeliverySettingsPage extends InstallerPage {
    private static final String[] DAYS = {"Domingo","Lunes","Martes","Miércoles","Jueves","Viernes","Sábado"};
    private static final int DECIMAL = InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL | InputType.TYPE_NUMBER_FLAG_SIGNED;
    private final Map<String,EditText> fields = new LinkedHashMap<>();
    private JSONObject saved;
    private EditText key, destinationLat, destinationLng;
    private CheckBox automatic;
    private final CheckBox[] dayOptions = new CheckBox[7];

    DeliverySettingsPage(MainActivity activity, Runnable back) {
        super(activity, "Configuración de domicilios", back);
        body.addView(status);
        activity.button(body,"Consultar configuración",this::load);
    }

    void load() { call("delivery-settings",null,value -> { if (value != null) render(value); }); }

    private void render(JSONObject value) {
        saved = value;
        fields.clear();
        body.removeAllViews();
        body.addView(activity.text("Modo y origen",20,activity.INK,true));
        automatic = checkbox("Cotización automática", "auto".equals(value.optString("mode")));
        add("origin","Dirección de origen",InputType.TYPE_CLASS_TEXT);
        add("lat","Latitud",DECIMAL); add("lng","Longitud",DECIMAL);
        key = activity.assistedInput(body, value.optBoolean("keyConfigured") ? "Nueva clave Geoapify (opcional)" : "Clave Geoapify", "",
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        body.addView(activity.text("Tarifas",20,activity.INK,true));
        add("base","Tarifa base (COP)",DECIMAL); add("included","Kilómetros incluidos",DECIMAL);
        add("per","Precio por kilómetro (COP)",DECIMAL); add("max","Cobertura máxima (km)",DECIMAL);
        body.addView(activity.text("Recargos",20,activity.INK,true));
        add("surcharge","Recargo (COP)",DECIMAL); add("surchargeKm","Distancia mínima (km)",DECIMAL);
        add("surchargeStart","Desde · HH:mm",InputType.TYPE_CLASS_TEXT); add("surchargeEnd","Hasta · HH:mm",InputType.TYPE_CLASS_TEXT);
        JSONArray days = value.optJSONArray("surchargeDays");
        for (int day = 0; day < DAYS.length; day++) {
            boolean selected = false;
            if (days != null) for (int n = 0; n < days.length(); n++) selected |= days.optInt(n, -1) == day;
            dayOptions[day] = checkbox(DAYS[day],selected);
        }
        activity.button(body,"Guardar tarifas",this::save);
        body.addView(activity.text("Cotización de prueba",20,activity.INK,true));
        body.addView(activity.text("Usa las tarifas guardadas. La prueba no modifica pedidos.",13,activity.MUTED,false));
        destinationLat = activity.assistedInput(body,"Latitud de destino","",DECIMAL);
        destinationLng = activity.assistedInput(body,"Longitud de destino","",DECIMAL);
        activity.button(body,"Probar conexión",() -> simulate(true));
        activity.button(body,"Simular cotización",() -> simulate(false));
        body.addView(status);
    }

    private CheckBox checkbox(String label, boolean checked) {
        CheckBox view = new CheckBox(activity);
        view.setText(label); view.setChecked(checked); body.addView(view);
        return view;
    }

    private void add(String id, String label, int type) {
        fields.put(id,activity.assistedInput(body,label,saved.isNull(id) ? "" : saved.optString(id),type));
    }

    private static double number(EditText input) {
        double value = Double.parseDouble(input.getText().toString().trim().replace(',','.'));
        if (Double.isNaN(value) || Double.isInfinite(value)) throw new NumberFormatException();
        return value;
    }

    private void save() {
        JSONArray days = new JSONArray();
        for (int day = 0; day < dayOptions.length; day++) if (dayOptions[day].isChecked()) days.put(day);
        JSONObject payload = activity.obj("revision",saved.optInt("revision"),"mode",automatic.isChecked()?"auto":"manual",
                "key",key.getText().toString().trim(),"surchargeDays",days);
        try {
            for (String id : new String[]{"origin","surchargeStart","surchargeEnd"})
                payload.put(id,fields.get(id).getText().toString().trim());
            for (String id : new String[]{"lat","lng","base","included","per","max","surcharge","surchargeKm"}) {
                EditText input = fields.get(id);
                if (("lat".equals(id) || "lng".equals(id)) && input.getText().toString().trim().isEmpty()) payload.put(id,JSONObject.NULL);
                else payload.put(id,number(input));
            }
        } catch (Exception invalid) { status.setText("Revisa los valores y coordenadas."); return; }
        call("delivery-settings",payload,value -> {
            if (value == null) return;
            saved = value;
            key.setText("");
            status.setText("Tarifas guardadas para las próximas cotizaciones");
        });
    }

    private void simulate(boolean probe) {
        double lat,lng;
        try {
            lat = probe ? saved.getDouble("lat") : number(destinationLat);
            lng = probe ? saved.getDouble("lng") : number(destinationLng);
        } catch (Exception invalid) { status.setText("Indica y guarda coordenadas válidas."); return; }
        call("delivery-simulate",activity.obj("lat",lat,"lng",lng,"probe",probe),value -> {
            if (value == null) return;
            if (!value.optBoolean("available")) status.setText(value.optString("message"));
            else status.setText(probe ? "Geoapify disponible" : value.optString("km")+" km · "+activity.money(value.optLong("fee"))+
                    " · Recargo "+activity.money(value.optLong("surcharge")));
        });
    }
}
