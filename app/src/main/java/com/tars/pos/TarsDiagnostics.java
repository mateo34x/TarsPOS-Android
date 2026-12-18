package com.tars.pos;

import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.widget.ScrollView;
import android.widget.TextView;
import android.graphics.Typeface;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Private bounded diagnostics: only fixed event names and numeric codes; no credentials or payloads. */
final class TarsDiagnostics {
    static final int EXPORT=6207;
    enum Event { APP_START, DASHBOARD_OK, DASHBOARD_FAILED, HTTP_STATUS, WS_OPEN, WS_ERROR, WS_CLOSE, WS_TIMEOUT, SESSION_REJECTED, CATALOG_RENDER }
    private static SharedPreferences prefs;
    static synchronized void init(Context context) {
        prefs=context.getApplicationContext().getSharedPreferences("tars_diagnostics_v1",Context.MODE_PRIVATE);
    }
    static synchronized void record(Event event,int code,long elapsed) {
        if(prefs==null)return;
        String line=new SimpleDateFormat("yyyy-MM-dd HH:mm:ss.SSS Z",Locale.US).format(new Date())+" "+event.name()+" code="+code+" ms="+elapsed+"\n";
        String log=prefs.getString("events","")+line;
        if(log.length()>24000){int cut=log.indexOf('\n',log.length()-24000);log=cut<0?line:log.substring(cut+1);}
        prefs.edit().putString("events",log).apply();
    }
    static synchronized String snapshot(){return prefs==null?"":prefs.getString("events","");}
    static void show(MainActivity a){
        ScrollView scroll=new ScrollView(a);
        TextView view=new TextView(a);view.setTextIsSelectable(true);view.setTypeface(Typeface.MONOSPACE);view.setPadding(20,20,20,20);view.setTextSize(12);scroll.addView(view);
        Handler handler=new Handler(Looper.getMainLooper());
        Runnable update=new Runnable(){public void run(){String log=snapshot();String display=log.isEmpty()?"Sin eventos registrados":log;if(!display.contentEquals(view.getText()))view.setText(display);handler.postDelayed(this,1000);}};
        AlertDialog dialog=new AlertDialog.Builder(a).setTitle("TARS Diagnóstico · en vivo").setView(scroll)
            .setPositiveButton("Exportar TXT",(d,w)->{Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("text/plain");i.putExtra(Intent.EXTRA_TITLE,"tars-diagnostico.txt");a.startActivityForResult(i,EXPORT);})
            .setNegativeButton("Cerrar",null).create();
        dialog.setOnDismissListener(d->handler.removeCallbacks(update));dialog.show();handler.post(update);
    }
    static void export(MainActivity a,Intent data){
        if(data==null||data.getData()==null)return;
        try(OutputStream out=a.getContentResolver().openOutputStream(data.getData(),"wt")){
            if(out==null)throw new java.io.IOException();
            out.write(snapshot().getBytes(StandardCharsets.UTF_8));
            android.widget.Toast.makeText(a,"Diagnóstico exportado",android.widget.Toast.LENGTH_SHORT).show();
        }catch(Exception e){android.widget.Toast.makeText(a,"No se pudo exportar",android.widget.Toast.LENGTH_SHORT).show();}
    }
}
