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
    private String deferredPhone;
    private final Runnable poll=this::tick;
    private final View recovery;
    private final LinearLayout centralCard;
    private final TextView centralLabel, centralButton;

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

        centralCard=card();
        centralLabel=detail(centralCard);
        centralButton=activity.text("Vincular con Central",16,activity.PALE,true);
        centralButton.setMinHeight(activity.dp(48));centralButton.setGravity(Gravity.CENTER_VERTICAL);
        centralButton.setOnClickListener(v->{JSONObject c=latest==null?null:latest.optJSONObject("central");if(c!=null&&c.optBoolean("linked")){send("centralRepair");}else centralDialog();});centralCard.addView(centralButton);
        centralCard.setVisibility(View.GONE);
        LinearLayout row = row();
        tile(row,"Iniciar","start",R.drawable.ic_server_play,0xff173928,GREEN,() -> command("Iniciar","start"));
        tile(row,"Detener","stop",R.drawable.ic_server_stop,0xff40272c,RED,() -> command("Detener","stop"));
        row = row();
        tile(row,"Reiniciar","restart",R.drawable.ic_server_refresh,0xff25364a,0xffa5cef8,() -> command("Reiniciar","restart"));
        tile(row,"Consultar estado","status",R.drawable.ic_server_status,TILE,NEUTRAL,this::load);
        row = row();
        tile(row,"Crear respaldo","backup",R.drawable.ic_server_backup,TILE,NEUTRAL,() -> command("Crear respaldo","backup"));
        tile(row,"Ver registros","logs",R.drawable.ic_server_logs,TILE,NEUTRAL,()->openLogs(false));
        row = row();
        tile(row,"Vincular WhatsApp","pair",R.drawable.ic_server_link,TILE,NEUTRAL,this::pairDialog);
        tile(row,"Comprobar impresora","printer",R.drawable.ic_print,TILE,NEUTRAL,() -> command("Comprobar impresora","printer"));

        LinearLayout print = card();
        TextView test = activity.text("Imprimir prueba USB",15,activity.INK,true);
        test.setMinHeight(activity.dp(46)); test.setGravity(Gravity.CENTER_VERTICAL);
        test.setFocusable(true); test.setOnClickListener(v -> command("Imprimir prueba USB","printerTest"));
        actions.put("printerTest",test); print.addView(test);
        activity.button(print,"Registro de impresiones",()->openLogs(true));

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
        JSONObject central=value==null?null:value.optJSONObject("central");
        centralCard.setVisibility(central==null?View.GONE:View.VISIBLE);
        if(central!=null){centralLabel.setText(central.optBoolean("linked")?"Central · Vinculado":"Central · Sin vincular");centralButton.setText(central.optBoolean("linked")?"Verificar / recuperar agente":"Vincular con Central");}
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
            if(value.optBoolean("printerPaused"))printer.setText("Impresión suspendida por seguridad");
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
            pairing.setVisibility(pair==null?View.GONE:View.VISIBLE);
            pairing.setText(pair==null?"":code.isEmpty()?"Generando código de WhatsApp…":"CÓDIGO DE VINCULACIÓN\n"+code+"\n\nEn WhatsApp: Dispositivos vinculados → Vincular dispositivo → Vincular con número de teléfono. No compartas el código.");
            pairing.setBackground(activity.bg(CARD,16));pairing.setPadding(activity.dp(16),activity.dp(14),activity.dp(16),activity.dp(14));
            pairing.setTextColor(activity.PALE);
            String linkedPhone=value.optString("linkedPhone");
            if(!linkedPhone.isEmpty())whatsapp.append(" · "+linkedPhone);
            changingStartup=true;startup.setChecked(value.optBoolean("auto"));changingStartup=false;
        }
        String queued=deferredCommand;
        String queuedPhone=deferredPhone;
        deferredCommand=null;deferredPhone=null;
        if(queued!=null&&value!=null)send(queued,queuedPhone);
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
        JSONObject central=latest==null?null:latest.optJSONObject("central");
        centralButton.setEnabled(!working&&central!=null&&central.optBoolean("available"));
    }

    private void command(String title,String action) {
        String message="printerTest".equals(action)?"Se enviará un comprobante de prueba sin registrar una venta.":"Esta operación se aplica al servidor del negocio.";
        activity.confirm(title,message,() -> send(action));
    }

    private void centralDialog(){
        LinearLayout panel=activity.vertical();panel.setPadding(activity.dp(22),activity.dp(10),activity.dp(22),activity.dp(8));
        android.widget.EditText origin=new com.google.android.material.textfield.TextInputEditText(activity),code=new com.google.android.material.textfield.TextInputEditText(activity);
        origin.setSingleLine(true);origin.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_URI);
        JSONObject c=latest==null?null:latest.optJSONObject("central");origin.setText("https://tarspos-android.mateo15rg.workers.dev");origin.setEnabled(false);
        code.setSingleLine(true);code.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
        panel.addView(activity.field("URL HTTPS de Central",origin));panel.addView(activity.field("Código de activación POS",code));
        androidx.appcompat.app.AlertDialog dialog=new com.google.android.material.dialog.MaterialAlertDialogBuilder(activity).setTitle("Vincular TARS POS").setView(panel).setNegativeButton("Cancelar",null).setPositiveButton("Vincular",null).create();
        dialog.show();dialog.getButton(-1).setOnClickListener(v->{
            String url=origin.getText().toString().trim(),secret=code.getText().toString().trim();
            if(!url.startsWith("https://")){origin.setError("Origen HTTPS requerido");return;}
            if(!secret.matches("[a-f0-9]{64}")){code.setError("Código de 64 caracteres");return;}
            if(submitting)return;submitting=true;enableActions();
            boolean accepted=call("server-control",activity.obj("action","centralEnroll","origin",url,"code",secret),value->{
                submitting=false;if(value!=null){try{if(latest!=null)latest.put("job",value.optJSONObject("job"));}catch(org.json.JSONException ignored){}load();}enableActions();
            });
            if(accepted){code.setText("");dialog.dismiss();}else{submitting=false;enableActions();origin.setError("Consulta en curso. Intenta de nuevo.");}
        });
    }

    private void pairDialog() {
        LinearLayout panel=activity.vertical();
        panel.setPadding(activity.dp(22),activity.dp(10),activity.dp(22),activity.dp(8));
        TextView lead=activity.text("1 de 2 · Número de WhatsApp",14,activity.PALE,true);
        panel.addView(lead);
        panel.addView(activity.text("Introduce el número de la cuenta con su prefijo internacional. El servidor se reiniciará al finalizar el intento.",15,activity.INK,false));
        android.widget.EditText phone=new com.google.android.material.textfield.TextInputEditText(activity);
        phone.setSingleLine(true);phone.setInputType(android.text.InputType.TYPE_CLASS_PHONE);
        phone.setText("+57 ");phone.setSelection(phone.length());
        phone.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(24)});
        panel.addView(activity.field("Número de WhatsApp",phone));
        androidx.appcompat.app.AlertDialog dialog=new com.google.android.material.dialog.MaterialAlertDialogBuilder(activity)
            .setTitle("Vincular WhatsApp").setView(panel).setNegativeButton("Cancelar",null)
            .setPositiveButton("Generar código",null).create();
        dialog.show();
        dialog.getButton(-1).setTextColor(activity.PALE);
        dialog.getButton(-1).setOnClickListener(v->{
            String number=phone.getText().toString().trim().replaceAll("[\\s()-]","").replaceFirst("^\\+","");
            if(!number.matches("[1-9][0-9]{7,14}")){phone.setError("Número internacional de 8 a 15 dígitos");return;}
            dialog.dismiss();send("pair",number);
        });
    }

    private void send(String command) { send(command,null); }
    private void send(String command,String phone) {
        if (!active()||submitting||deferredCommand!=null) return;
        submitting=true;enableActions();
        if (!call("server-control",phone==null?activity.obj("action",command):activity.obj("action",command,"phone",phone),value -> {
            submitting=false;
            if(value!=null){try{if(latest!=null)latest.put("job",value.optJSONObject("job"));}catch(org.json.JSONException ignored){}
                job.setText("Operación iniciada");load();}
            else if(latest!=null){
                changingStartup=true;startup.setChecked(latest.optBoolean("auto"));changingStartup=false;
            }
            enableActions();
        })) { submitting=false;deferredCommand=command;deferredPhone=phone;enableActions(); }
    }

    private void openLogs(boolean printerOnly){
        final class LogsPage extends InstallerPage {
            final TextView contents;
            LogsPage(){
                super(ServerControlPage.this.activity,printerOnly?"Registro de impresiones":"Registros del supervisor",ServerControlPage.this::resume);
                screen.setBackgroundColor(PAGE);
                contents=activity.text("",15,activity.INK,false);
                body.addView(contents);body.addView(status);activity.button(body,"Actualizar registros",this::update);
            }
            void update(){call("server-control",null,value->{
                JSONArray lines=value==null?null:value.optJSONArray(printerOnly?"printerEvents":"events");
                StringBuilder out=new StringBuilder();
                if(lines!=null)for(int i=lines.length()-1;i>=0;i--){
                    JSONObject line=lines.optJSONObject(i);
                    if(line!=null)out.append(activity.date(line.optLong("at"))).append(" · ").append(line.optString("message")).append('\n');
                }
                if(printerOnly&&value!=null&&value.optBoolean("printerPaused"))out.insert(0,"IMPRESIÓN SUSPENDIDA · revisa el papel antes de ejecutar una prueba USB.\n\n");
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
