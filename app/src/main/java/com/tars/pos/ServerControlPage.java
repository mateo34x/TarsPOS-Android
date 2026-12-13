package com.tars.pos;

import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.ArrayList;
import org.json.JSONArray;
import org.json.JSONObject;

final class ServerControlPage extends InstallerPage {
    private static final int OK = 0xffa8e3c1;
    private final TextView headline, pairing, events, job;
    private final TextView api, whatsapp, db, boot;
    private final ArrayList<android.view.View> actions = new ArrayList<>();

    ServerControlPage(MainActivity activity) {
        super(activity,"Control del servidor",activity::closeInstallerPage);
        LinearLayout hero = card(body);
        headline = activity.text("Consultando supervisor…",28,activity.INK,true);
        hero.addView(headline);
        LinearLayout first = row(hero);
        whatsapp = metric(first,"WhatsApp");
        api = metric(first,"API");
        LinearLayout second = row(hero);
        db = metric(second,"Base de datos");
        boot = metric(second,"Inicio automático");
        body.addView(status);
        job = activity.text("",14,activity.MUTED,false);
        body.addView(job);
        LinearLayout power = card(body);
        power.addView(activity.text("Servicio POS",20,activity.INK,true));
        LinearLayout controls = row(power);
        action(controls,"Iniciar","start"); action(controls,"Detener","stop"); action(controls,"Reiniciar","restart");
        LinearLayout maintenance = card(body);
        maintenance.addView(activity.text("Mantenimiento",20,activity.INK,true));
        LinearLayout firstTools = row(maintenance);
        action(firstTools,"Respaldar","backup"); action(firstTools,"Detectar USB","printer");
        LinearLayout secondTools = row(maintenance);
        action(secondTools,"Activar arranque","autoOn"); action(secondTools,"Desactivar arranque","autoOff");
        action(row(maintenance),"Vincular WhatsApp","pair");
        pairing = activity.text("",16,activity.INK,true);
        pairing.setTextIsSelectable(true);
        maintenance.addView(pairing);
        LinearLayout history = card(body);
        history.addView(activity.text("Actividad reciente",20,activity.INK,true));
        events = activity.text("Sin actividad registrada",14,activity.MUTED,false);
        history.addView(events);
        activity.button(body,"Actualizar estado",this::load);
        setActions(false);
    }

    void start() { activity.timer.post(this::tick); }

    private void tick() {
        if (!active()) return;
        if (activity.active) load();
        activity.timer.postDelayed(this::tick,3000);
    }

    private void load() { call("server-control",null,this::display); }

    private void display(JSONObject result) {
        if (result == null) {
            headline.setText("Supervisor no disponible");
            for(TextView value : new TextView[]{api,whatsapp,db,boot}) value.setText("Sin confirmar");
            job.setText(""); pairing.setText("");
            setActions(false);
            return;
        }
        boolean running = result.optBoolean("running");
        headline.setText(running ? "En ejecución" : "Detenido");
        headline.setTextColor(running ? OK : activity.INK);
        String state = result.optString("whatsapp");
        whatsapp.setText("receiving".equals(state) || "connected_unverified".equals(state) ? "Conectado" : "Desconectado");
        api.setText(result.optBoolean("api") ? "Disponible" : "No disponible");
        db.setText(result.optBoolean("database") ? "Disponible" : "Por verificar");
        boot.setText(result.optBoolean("auto") ? "Activado" : "Desactivado");
        JSONObject operation = result.optJSONObject("job");
        String phase = operation == null ? "" : operation.optString("state");
        job.setText(phase.isEmpty() ? "" : "Operación: "+operation.optString("action")+" · "+
                ("running".equals(phase) ? "En curso" : "done".equals(phase) ? "Terminada" : "Revisar diagnóstico"));
        JSONObject pair = result.optJSONObject("pairing");
        String code = pair == null ? "" : pair.optString("code");
        pairing.setText(pair == null ? "" : code.isEmpty() ? "Esperando código…" : "Código de vinculación: "+code);
        JSONArray log = result.optJSONArray("events");
        StringBuilder lines = new StringBuilder();
        if (log != null) for (int i = log.length()-1; i >= Math.max(0, log.length()-8); i--) {
            JSONObject line = log.optJSONObject(i);
            if (line != null) lines.append(line.optString("message")).append('\n');
        }
        events.setText(lines.length() == 0 ? "Sin actividad registrada" : lines.toString().trim());
        setActions(!"running".equals(phase));
        for (android.view.View control : actions) {
            String command = (String) control.getTag();
            if (("pair".equals(command) && result.optBoolean("linked")) || ("start".equals(command) && running) ||
                    (("stop".equals(command) || "restart".equals(command)) && !running)) control.setEnabled(false);
        }
    }

    private LinearLayout card(LinearLayout parent) {
        LinearLayout panel = activity.vertical();
        panel.setBackground(activity.bg(activity.PANEL, 18));
        panel.setPadding(activity.dp(16),activity.dp(14),activity.dp(16),activity.dp(12));
        LinearLayout.LayoutParams position = new LinearLayout.LayoutParams(-1,-2);
        position.bottomMargin = activity.dp(12);
        parent.addView(panel,position);
        return panel;
    }

    private LinearLayout row(LinearLayout parent) {
        LinearLayout line = new LinearLayout(activity);
        line.setPadding(0,activity.dp(8),0,0);
        parent.addView(line);
        return line;
    }

    private TextView metric(LinearLayout row, String label) {
        LinearLayout cell = activity.vertical();
        cell.addView(activity.text(label,13,activity.MUTED,false));
        TextView value = activity.text("—",16,activity.INK,true);
        cell.addView(value);
        row.addView(cell,new LinearLayout.LayoutParams(0,-2,1));
        return value;
    }

    private void action(LinearLayout row, String label, String command) {
        android.widget.Button button=activity.control(label,() -> activity.confirm(label,
                "Esta operación se aplica al servidor de este negocio.", () -> {
                    if (!active()) return;
                    setActions(false);
                    call("server-control",activity.obj("action",command),value -> {
                        if (value != null) job.setText("Operación iniciada");
                        else setActions(true);
                    });
                }));
        button.setSingleLine(false);
        button.setTag(command);
        row.addView(button,new LinearLayout.LayoutParams(0,-2,1));
        actions.add(button);
    }

    private void setActions(boolean enabled) {
        for (android.view.View button : actions) button.setEnabled(enabled);
    }
}
