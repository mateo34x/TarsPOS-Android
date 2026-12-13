package com.tars.pos;

import android.content.res.ColorStateList;
import android.graphics.drawable.RippleDrawable;
import android.view.Gravity;
import android.view.View;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import androidx.appcompat.widget.SwitchCompat;
import java.util.LinkedHashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

final class ServerControlPage extends InstallerPage {
    private static final int PAGE = 0xff15161b, CARD = 0xff24262e, TILE = 0xff30313b;
    private static final int GREEN = 0xff51d68a, RED = 0xfffbabb1, NEUTRAL = 0xffded9f6;
    private final TextView headline, pairing, job, api, whatsapp, database, printer, printDetail;
    private final ProgressBar progress;
    private final SwitchCompat startup;
    private final Map<String,View> actions = new LinkedHashMap<>();
    private JSONObject latest;
    private boolean changingStartup, submitting;
    private String deferredCommand;
    private final Runnable poll=this::tick;
    private final View recovery;

    ServerControlPage(MainActivity activity) {
        super(activity,"Control del servidor",activity::closeInstallerPage);
        screen.setBackgroundColor(PAGE);
        LinearLayout hero = card();
        hero.addView(activity.text("Estado del servidor",15,activity.MUTED,true));
        headline = activity.text("Consultando…",27,activity.INK,true);
        hero.addView(headline);
        View divider = new View(activity);
        divider.setBackgroundColor(0xff42444e);
        LinearLayout.LayoutParams rule = new LinearLayout.LayoutParams(-1,activity.dp(1));
        rule.setMargins(0,activity.dp(12),0,activity.dp(12));
        hero.addView(divider,rule);
        whatsapp = detail(hero); database = detail(hero); api = detail(hero); printer = detail(hero);
        printDetail = activity.text("",13,activity.MUTED,false);
        hero.addView(printDetail);
        progress = new ProgressBar(activity,null,android.R.attr.progressBarStyleHorizontal);
        progress.setIndeterminate(true);
        progress.setVisibility(View.GONE);
        body.addView(progress,new LinearLayout.LayoutParams(-1,activity.dp(5)));
        job = activity.text("",14,activity.MUTED,true);
        job.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        body.addView(job); body.addView(status);
        pairing = activity.text("",16,activity.INK,true);
        pairing.setTextIsSelectable(true);
        body.addView(pairing);

        LinearLayout row = row();
        tile(row,"Iniciar","start",R.drawable.ic_server_play,0xff173928,GREEN,() -> command("Iniciar","start"));
        tile(row,"Detener","stop",R.drawable.ic_server_stop,0xff40272c,RED,() -> command("Detener","stop"));
        row = row();
        tile(row,"Reiniciar","restart",R.drawable.ic_server_refresh,0xff25364a,0xffa5cef8,() -> command("Reiniciar","restart"));
        tile(row,"Consultar estado","status",R.drawable.ic_server_status,TILE,NEUTRAL,this::load);
        row = row();
        tile(row,"Crear respaldo","backup",R.drawable.ic_server_backup,TILE,NEUTRAL,() -> command("Crear respaldo","backup"));
        tile(row,"Ver registros","logs",R.drawable.ic_server_logs,TILE,NEUTRAL,this::openLogs);
        row = row();
        tile(row,"Vincular WhatsApp","pair",R.drawable.ic_server_link,TILE,NEUTRAL,() -> command("Vincular WhatsApp","pair"));
        tile(row,"Comprobar impresora","printer",R.drawable.ic_print,TILE,NEUTRAL,() -> command("Comprobar impresora","printer"));

        LinearLayout print = card();
        TextView test = activity.text("Imprimir prueba USB",15,activity.INK,true);
        test.setMinHeight(activity.dp(46)); test.setGravity(Gravity.CENTER_VERTICAL);
        test.setFocusable(true); test.setOnClickListener(v -> command("Imprimir prueba USB","printerTest"));
        actions.put("printerTest",test); print.addView(test);

        LinearLayout auto = card();
        startup = new SwitchCompat(activity);
        startup.setText("Arranque automático");
        startup.setTextColor(activity.INK);
        startup.setTextSize(18);
        startup.setMinHeight(activity.dp(48));
        startup.setThumbTintList(ColorStateList.valueOf(0xffedf9ef));
        startup.setTrackTintList(new ColorStateList(new int[][]{new int[]{android.R.attr.state_checked},new int[]{}},new int[]{GREEN,0xff636572}));
        startup.setOnCheckedChangeListener((view,value) -> {
            if(!changingStartup) send(value ? "autoOn" : "autoOff");
        });
        auto.addView(startup);
        auto.addView(activity.text("Inicia los servicios al encender Android con Termux:Boot.",13,activity.MUTED,false));
        recovery=activity.control("Recuperar supervisor en este Android",() -> activity.confirm("Recuperar supervisor",
            "Se necesita el permiso Run commands in Termux y habilitar allow-external-apps en Termux.",activity::recoverSupervisor));
        recovery.setVisibility(View.GONE);body.addView(recovery);
        enableActions();
    }

    void start() { activity.timer.removeCallbacks(poll);activity.timer.post(poll); }

    private void tick() {
        if (!active()) return;
        if (activity.active) load();
        activity.timer.postDelayed(poll,3000);
    }

    private void load() { call("server-control",null,this::display); }

    private void display(JSONObject value) {
        latest=value;
        if(value==null){
            headline.setText("No disponible");
            headline.setTextColor(RED);
            for(TextView label : new TextView[]{whatsapp,database,api,printer,printDetail,job,pairing}) label.setText("");
            recovery.setVisibility("127.0.0.1".equals(session.host)?View.VISIBLE:View.GONE);
        }else{
            recovery.setVisibility(View.GONE);
            boolean running=value.optBoolean("running");
            String service=value.optString("serverState",running?"running":"stopped");
            headline.setText(running?"✓  En ejecución":"stopped".equals(service)?"■  Detenido":"No disponible");
            headline.setTextColor(running?GREEN:RED);
            String state=value.optString("whatsapp");
            mark(whatsapp,"WhatsApp","receiving".equals(state)||"connected_unverified".equals(state),"conectado","desconectado");
            mark(database,"Base de datos",value.optBoolean("database"),"disponible","no disponible");
            mark(api,"API",value.optBoolean("api"),"activa","no disponible");
            JSONObject usb=value.optJSONObject("printer");
            boolean detected=usb!=null&&usb.optBoolean("detected");
            mark(printer,"Impresora",detected,"USB detectada","por comprobar");
            if(usb!=null){
                String permission=usb.optString("permission");
                String sent=usb.optString("lastPrint");
                printDetail.setText(("granted".equals(permission)?"Permiso concedido": "denied".equals(permission)?"Permiso sin confirmar":"Permiso por verificar")+
                    ("sent".equals(sent)?" · Prueba enviada": "uncertain".equals(sent)?" · Prueba no confirmada":""));
            }
            JSONObject currentJob=value.optJSONObject("job");
            String phase=currentJob==null?"":currentJob.optString("state");
            job.setText("running".equals(phase)?"Operación en curso…":"error".equals(phase)?currentJob.optString("message","Operación no confirmada"):
                "done".equals(phase)?"Última operación completada":"");
            JSONObject pair=value.optJSONObject("pairing");
            String code=pair==null?"":pair.optString("code");
            pairing.setText(pair==null?"":code.isEmpty()?"Esperando código…":"Código de vinculación: "+code);
            changingStartup=true;startup.setChecked(value.optBoolean("auto"));changingStartup=false;
        }
        String queued=deferredCommand;
        deferredCommand=null;
        if(queued!=null&&value!=null)send(queued);
        else enableActions();
    }

    private void enableActions() {
        JSONObject job=latest==null?null:latest.optJSONObject("job");
        boolean working=submitting||deferredCommand!=null||(job!=null&&"running".equals(job.optString("state")));
        boolean running=latest!=null&&latest.optBoolean("running");
        boolean linked=latest!=null&&latest.optBoolean("linked");
        progress.setVisibility(working?View.VISIBLE:View.GONE);
        for(Map.Entry<String,View> entry : actions.entrySet()){
            String action=entry.getKey();
            boolean allowed="status".equals(action)||"logs".equals(action)||
                (latest!=null&&!working&&!("start".equals(action)&&running)&&
                    !(( "stop".equals(action)||"restart".equals(action)||"printerTest".equals(action))&&!running)&&
                    !("pair".equals(action)&&linked));
            entry.getValue().setEnabled(allowed);entry.getValue().setAlpha(allowed?1f:.64f);
        }
        startup.setEnabled(!working&&latest!=null);
    }

    private void command(String title,String action) {
        String message="printerTest".equals(action)?"Se enviará un comprobante de prueba sin registrar una venta.":"Esta operación se aplica al servidor del negocio.";
        activity.confirm(title,message,() -> send(action));
    }

    private void send(String command) {
        if (!active()||submitting||deferredCommand!=null) return;
        submitting=true;enableActions();
        if (!call("server-control",activity.obj("action",command),value -> {
            submitting=false;
            if(value!=null){try{if(latest!=null)latest.put("job",value.optJSONObject("job"));}catch(org.json.JSONException ignored){}
                job.setText("Operación iniciada");load();}
            else if(latest!=null){
                changingStartup=true;startup.setChecked(latest.optBoolean("auto"));changingStartup=false;
            }
            enableActions();
        })) { submitting=false;deferredCommand=command;enableActions(); }
    }

    private void openLogs(){
        final class LogsPage extends InstallerPage {
            final TextView contents;
            LogsPage(){
                super(ServerControlPage.this.activity,"Registros del supervisor",ServerControlPage.this::resume);
                screen.setBackgroundColor(PAGE);
                contents=activity.text("",15,activity.INK,false);
                body.addView(contents);body.addView(status);activity.button(body,"Actualizar registros",this::update);
            }
            void update(){call("server-control",null,value->{
                JSONArray lines=value==null?null:value.optJSONArray("events");
                StringBuilder out=new StringBuilder();
                if(lines!=null)for(int i=lines.length()-1;i>=0;i--){
                    JSONObject line=lines.optJSONObject(i);
                    if(line!=null)out.append(activity.date(line.optLong("at"))).append(" · ").append(line.optString("message")).append('\n');
                }
                contents.setText(out.length()==0?"Sin registros disponibles":out.toString());
            });}
        }
        LogsPage page=new LogsPage(); page.show(); page.update();
    }

    private void resume(){show();start();}

    private LinearLayout card() {
        LinearLayout panel=activity.vertical();
        panel.setBackground(activity.bg(CARD,16));
        panel.setPadding(activity.dp(16),activity.dp(14),activity.dp(16),activity.dp(14));
        LinearLayout.LayoutParams position=new LinearLayout.LayoutParams(-1,-2);
        position.bottomMargin=activity.dp(10);
        body.addView(panel,position);
        return panel;
    }

    private LinearLayout row(){
        LinearLayout row=new LinearLayout(activity);
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);
        p.bottomMargin=activity.dp(10);
        body.addView(row,p);
        return row;
    }

    private TextView detail(LinearLayout panel){
        TextView label=activity.text("",17,activity.INK,true);panel.addView(label);return label;
    }

    private void mark(TextView label,String noun,boolean positive,String yes,String no){
        label.setText((positive?"✓  ":"◌  ")+noun+" "+(positive?yes:no));
        label.setTextColor(positive?activity.INK:activity.MUTED);
    }

    private void tile(LinearLayout row,String title,String name,int icon,int background,int tint,Runnable action) {
        LinearLayout view=activity.vertical();
        view.setMinimumHeight(activity.dp(116));view.setGravity(Gravity.CENTER);
        view.setPadding(activity.dp(9),activity.dp(13),activity.dp(9),activity.dp(13));
        view.setBackground(new RippleDrawable(ColorStateList.valueOf(0x33ffffff),activity.bg(background,16),null));
        view.setOnClickListener(v->action.run());view.setFocusable(true);view.setContentDescription(title);
        ImageView image=new ImageView(activity);
        image.setImageResource(icon);image.setColorFilter(tint);
        image.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        view.addView(image,new LinearLayout.LayoutParams(activity.dp(32),activity.dp(32)));
        TextView caption=activity.text(title,17,tint,true);caption.setGravity(Gravity.CENTER);
        caption.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        view.addView(caption);
        LinearLayout.LayoutParams position=new LinearLayout.LayoutParams(0,-1,1);
        if(row.getChildCount()>0)position.leftMargin=activity.dp(10);
        row.addView(view,position);actions.put(name,view);
    }
}
