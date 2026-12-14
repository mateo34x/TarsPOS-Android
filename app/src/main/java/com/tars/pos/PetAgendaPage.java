package com.tars.pos;

import android.app.DatePickerDialog;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.view.Gravity;
import android.widget.*;
import androidx.appcompat.app.AlertDialog;
import com.google.android.material.dialog.MaterialAlertDialogBuilder;
import com.google.android.material.textfield.TextInputEditText;
import org.json.*;
import java.text.SimpleDateFormat;
import java.util.*;

final class PetAgendaPage extends InstallerPage {
    private final LinearLayout rows;
    private final TextView dateLabel, summary, filterLabel;
    private String date=day(new Date()), filter="all";
    private JSONObject latest;
    private boolean pending;
    private final String[] states={"all","review","quoted","confirmed","in_service","completed","cancelled","expired"};
    private final String[] labels={"Todas","Por valorar","Por aceptar","Confirmadas","En servicio","Finalizadas","Canceladas","Vencidas"};
    private final Runnable poll=this::tick;
    PetAgendaPage(MainActivity activity){
        super(activity,"TARS Pet · Agenda",activity::closeInstallerPage);
        TextView intro=activity.text("Agenda de peluquería",27,activity.INK,true);
        body.addView(intro);body.addView(activity.text("Citas, valoraciones y disponibilidad",14,activity.MUTED,false));
        dateLabel=activity.text("",21,activity.PALE,true);body.addView(dateLabel);
        LinearLayout controls=new LinearLayout(activity);controls.setGravity(Gravity.CENTER_VERTICAL);
        for(String name:new String[]{"Hoy","Fecha","Siguiente"}) {
            final String option=name;
            android.view.View button=activity.control(name,()->{
                if(pending)return;
                if("Fecha".equals(option)){Calendar c=calendar();new DatePickerDialog(activity,(v,y,m,d)->{date=String.format(Locale.US,"%04d-%02d-%02d",y,m+1,d);load();},c.get(Calendar.YEAR),c.get(Calendar.MONTH),c.get(Calendar.DAY_OF_MONTH)).show();}
                else if("Hoy".equals(option)){date=day(new Date());load();}
                else{Calendar c=calendar();c.add(Calendar.DATE,1);date=day(c.getTime());load();}
            });controls.addView(button,new LinearLayout.LayoutParams(0,-2,1));
        }body.addView(controls);
        summary=activity.text("",18,activity.INK,true);body.addView(summary);
        filterLabel=activity.text("Todas las citas",14,activity.MUTED,true);body.addView(filterLabel);
        activity.button(body,"Filtrar por estado",()->new MaterialAlertDialogBuilder(activity).setTitle("Estado de citas").setItems(labels,(d,i)->{filter=states[i];filterLabel.setText(labels[i]);load();}).show());
        activity.button(body,"Horarios y bot",this::settings);
        activity.button(body,"Servicios y duración",this::services);
        activity.button(body,"Actualizar agenda",this::load);
        body.addView(status);
        rows=activity.vertical();body.addView(rows);
    }
    private static String day(Date d){SimpleDateFormat f=new SimpleDateFormat("yyyy-MM-dd",Locale.US);f.setTimeZone(TimeZone.getTimeZone("America/Bogota"));return f.format(d);}
    private Calendar calendar(){Calendar c=Calendar.getInstance(TimeZone.getTimeZone("America/Bogota"));try{SimpleDateFormat f=new SimpleDateFormat("yyyy-MM-dd",Locale.US);f.setTimeZone(c.getTimeZone());c.setTime(f.parse(date));}catch(Exception ignored){}return c;}
    void start(){activity.timer.removeCallbacks(poll);activity.timer.post(poll);}
    private void tick(){if(!active())return;if(activity.active)load();activity.timer.postDelayed(poll,5000);}
    private void load(){
        if(pending)return;
        final String requested=date, selected=filter;
        pending=true;
        if(!call("pet-agenda",activity.obj("action","list","date",requested,"filter",selected),value->{
            pending=false;
            if(!date.equals(requested)||!filter.equals(selected)){load();return;}
            if(value==null){rows.removeAllViews();summary.setText("Agenda no disponible");return;}
            if(latest!=null&&MainActivity.sameJson(latest,value,true))return;
            latest=value;display(value);
        }))pending=false;
    }
    private void display(JSONObject value){
        dateLabel.setText(value.optString("date")+" · "+(session.test?"PRUEBAS":"REAL"));
        JSONObject counts=value.optJSONObject("counts");if(counts==null)counts=new JSONObject();
        summary.setText(value.optInt("total")+" citas · "+counts.optInt("review")+" por valorar · "+counts.optInt("confirmed")+" confirmadas");
        rows.removeAllViews();JSONArray list=value.optJSONArray("appointments");
        if(list==null||list.length()==0){rows.addView(activity.text("No hay citas con este filtro.",16,activity.MUTED,false));return;}
        for(int i=0;i<list.length();i++){
            JSONObject a=list.optJSONObject(i);if(a==null)continue;
            LinearLayout card=activity.vertical();card.setPadding(activity.dp(16),activity.dp(16),activity.dp(16),activity.dp(16));card.setBackground(activity.bg(activity.PANEL,20));
            LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.bottomMargin=activity.dp(10);rows.addView(card,lp);
            card.addView(activity.text(a.optString("hour")+" – "+a.optString("endHour")+"  ·  "+a.optString("label"),14,activity.PALE,true));
            card.addView(activity.text(a.optString("pet")+" · "+a.optString("service"),22,activity.INK,true));
            card.addView(activity.text(a.optString("owner")+" · +"+a.optString("phone"),14,activity.MUTED,false));
            card.addView(activity.text("Tamaño: "+a.optString("size")+"\nObservaciones: "+a.optString("observations"),15,activity.INK,false));
            card.addView(activity.text(a.isNull("price")?"Precio pendiente":"Precio: $"+a.optLong("price")+" COP",16,activity.PALE,true));
            JSONArray notices=a.optJSONArray("notifications");if(notices!=null)for(int n=0;n<notices.length();n++){JSONObject x=notices.optJSONObject(n);if(x!=null)card.addView(activity.text(x.optString("type")+" · "+x.optString("state"),12,activity.MUTED,false));}
            if(a.optBoolean("hasPhoto"))activity.button(card,"Ver foto de la mascota",()->photo(a));
            String state=a.optString("status");
            if("review".equals(state))activity.button(card,"Valorar y cotizar",()->quote(a));
            if("confirmed".equals(state))activity.button(card,"Iniciar servicio",()->confirmState(a,"in_service"));
            if("in_service".equals(state))activity.button(card,"Finalizar servicio",()->confirmState(a,"completed"));
            if(Arrays.asList("review","quoted","confirmed").contains(state))activity.button(card,"Cancelar cita",()->activity.confirm("Cancelar cita","El turno se liberará y se notificará al cliente cuando el bot esté conectado.",()->mutate(activity.obj("action","cancel","id",a.optString("id")))));
        }
    }
    private void photo(JSONObject a){
        if(pending)return;
        pending=true;
        if(!call("pet-agenda",activity.obj("action","photo","id",a.optString("id")),result->{
            pending=false;if(result==null)return;
            try{byte[] b=android.util.Base64.decode(result.optString("image"),0);BitmapFactory.Options o=new BitmapFactory.Options();o.inJustDecodeBounds=true;BitmapFactory.decodeByteArray(b,0,b.length,o);o.inSampleSize=Math.max(1,Math.max(o.outWidth,o.outHeight)/1200);o.inJustDecodeBounds=false;Bitmap image=BitmapFactory.decodeByteArray(b,0,b.length,o);if(image==null)throw new IllegalArgumentException();ImageView view=new ImageView(activity);view.setImageBitmap(image);view.setAdjustViewBounds(true);new MaterialAlertDialogBuilder(activity).setTitle(a.optString("pet")).setView(view).setPositiveButton("Cerrar",null).show();}
            catch(Exception e){status.setText("Foto no disponible");}
        }))pending=false;
    }
    private EditText field(LinearLayout panel,String label,String value,boolean numeric){
        EditText edit=new TextInputEditText(activity);edit.setSingleLine(true);edit.setText(value);if(numeric)edit.setInputType(android.text.InputType.TYPE_CLASS_NUMBER);panel.addView(activity.field(label,edit));return edit;
    }
    private void quote(JSONObject a){
        LinearLayout panel=activity.vertical();panel.setPadding(activity.dp(20),activity.dp(8),activity.dp(20),activity.dp(8));
        panel.addView(activity.text("Revisa primero la foto, tamaño, servicio y observaciones. El cliente debe aceptar la cotización.",14,activity.MUTED,false));
        EditText price=field(panel,"Precio en COP","",true),minutes=field(panel,"Duración en minutos",a.optString("minutes","90"),true);
        AlertDialog d=new MaterialAlertDialogBuilder(activity).setTitle("Cotizar "+a.optString("pet")).setView(panel).setNegativeButton("Cancelar",null).setPositiveButton("Enviar cotización",null).create();d.show();
        d.getButton(-1).setOnClickListener(v->{try{int p=Integer.parseInt(price.getText().toString()),m=Integer.parseInt(minutes.getText().toString());if(p<0||p>10000000||m<15||m>360)throw new IllegalArgumentException();if(pending){status.setText("Espera la consulta actual");return;}d.dismiss();mutate(activity.obj("action","quote","id",a.optString("id"),"price",p,"minutes",m));}catch(Exception e){price.setError("Revisa precio y duración");}});
    }
    private void confirmState(JSONObject a,String state){activity.confirm("Actualizar cita","Confirma el estado del servicio.",()->mutate(activity.obj("action","state","id",a.optString("id"),"status",state)));}
    private void settings(){
        JSONObject s=latest==null?null:latest.optJSONObject("settings");if(s==null)return;
        LinearLayout panel=activity.vertical();panel.setPadding(activity.dp(20),activity.dp(8),activity.dp(20),activity.dp(8));
        Switch enabled=new Switch(activity);enabled.setText("Bot activo");enabled.setTextColor(activity.INK);enabled.setChecked(s.optBoolean("enabled"));panel.addView(enabled);
        EditText open=field(panel,"Apertura HH:MM",s.optString("open"),false),close=field(panel,"Cierre HH:MM",s.optString("close"),false),reminder=field(panel,"Recordatorio HH:MM",s.optString("reminder"),false);
        panel.addView(activity.text("Días activos (1=lunes, 7=domingo)",13,activity.MUTED,false));
        StringBuilder days=new StringBuilder();JSONArray old=s.optJSONArray("weekdays");if(old!=null)for(int i=0;i<old.length();i++){if(i>0)days.append(",");int day=old.optInt(i);days.append(day==0?7:day);}
        EditText weekdays=field(panel,"Días separados por coma",days.toString(),false);
        AlertDialog d=new MaterialAlertDialogBuilder(activity).setTitle("Horarios y recordatorios").setView(panel).setNegativeButton("Cancelar",null).setPositiveButton("Guardar",null).create();d.show();
        d.getButton(-1).setOnClickListener(v->{try{JSONObject next=new JSONObject(s.toString());next.put("enabled",enabled.isChecked());next.put("open",open.getText().toString());next.put("close",close.getText().toString());next.put("reminder",reminder.getText().toString());JSONArray a=new JSONArray();for(String x:weekdays.getText().toString().split(",")){int day=Integer.parseInt(x.trim());if(day<1||day>7)throw new IllegalArgumentException();a.put(day%7);}next.put("weekdays",a);if(pending)return;d.dismiss();mutate(activity.obj("action","settings","settings",next));}catch(Exception e){weekdays.setError("Revisa los días");}});
    }
    private void services(){
        JSONObject s=latest==null?null:latest.optJSONObject("settings");if(s==null)return;
        LinearLayout panel=activity.vertical();panel.setPadding(activity.dp(20),activity.dp(8),activity.dp(20),activity.dp(8));
        panel.addView(activity.text("Un servicio por línea: nombre | minutos. Ejemplo: Baño | 60. Los precios se definen tras valorar cada mascota.",14,activity.MUTED,false));
        EditText editor=new TextInputEditText(activity);editor.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE);editor.setMinLines(4);
        StringBuilder lines=new StringBuilder();JSONArray list=s.optJSONArray("services");if(list!=null)for(int i=0;i<list.length();i++){JSONObject x=list.optJSONObject(i);if(x!=null){if(lines.length()>0)lines.append('\n');lines.append(x.optString("name")).append(" | ").append(x.optInt("minutes"));}}
        editor.setText(lines.toString());panel.addView(activity.field("Servicios",editor));
        AlertDialog d=new MaterialAlertDialogBuilder(activity).setTitle("Servicios de la peluquería").setView(panel).setNegativeButton("Cancelar",null).setPositiveButton("Guardar",null).create();d.show();
        d.getButton(-1).setOnClickListener(v->{try{JSONArray services=new JSONArray();Set<String> names=new HashSet<>();for(String line:editor.getText().toString().split("\n")){if(line.trim().isEmpty())continue;String[] parts=line.split("\\|",-1);if(parts.length!=2)throw new IllegalArgumentException();String name=parts[0].trim();int minutes=Integer.parseInt(parts[1].trim());if(name.length()<2||name.length()>60||minutes<15||minutes>360||!names.add(name.toLowerCase(Locale.ROOT)))throw new IllegalArgumentException();services.put(activity.obj("name",name,"minutes",minutes));}if(services.length()<1||services.length()>20)throw new IllegalArgumentException();if(pending)return;JSONObject updated=new JSONObject(s.toString());updated.put("services",services);d.dismiss();mutate(activity.obj("action","settings","settings",updated));}catch(Exception e){editor.setError("Revisa nombres y duración (15–360 min)");}});
    }
    private void mutate(JSONObject body){
        if(pending){status.setText("Espera la consulta en curso");return;}
        pending=true;
        if(!call("pet-agenda",body,value->{pending=false;if(value!=null){latest=null;Toast.makeText(activity,value.optString("message"),Toast.LENGTH_LONG).show();load();}}))pending=false;
    }
}
