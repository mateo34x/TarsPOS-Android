package com.tars.pos;

import android.view.View;
import android.widget.*;
import com.google.android.material.dialog.MaterialAlertDialogBuilder;
import org.json.*;
import java.util.UUID;

final class PetInboxPage extends InstallerPage {
    private final LinearLayout rows;
    private final EditText search;
    private String filter="all",thread="";
    PetInboxPage(MainActivity a){
        super(a,"TARS PET · Inbox",a::closeInstallerPage);
        search=new EditText(a);search.setSingleLine(true);search.setHint("Buscar dueño, mascota o teléfono");body.addView(search);
        activity.button(body,"Buscar / Actualizar",this::load);
        LinearLayout tabs=new LinearLayout(a);
        String[] labels={"Todas","Nuevas","Manual","Agendadas"},keys={"all","unread","manual","booked"};
        for(int i=0;i<keys.length;i++){String value=keys[i];TextView t=activity.text(labels[i],12,activity.PALE,true);t.setGravity(android.view.Gravity.CENTER);t.setMinHeight(a.dp(44));tabs.addView(t,new LinearLayout.LayoutParams(0,-2,1));t.setOnClickListener(v->{filter=value;thread="";load();});}
        body.addView(tabs);body.addView(status);rows=a.vertical();body.addView(rows);
    }
    private void text(LinearLayout p,String s,int size,int color,boolean bold){p.addView(activity.text(s,size,color,bold));}
    private LinearLayout card(){LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.bottomMargin=activity.dp(9);return activity.cardInto(rows,activity.PANEL,p,null);}
    private JSONArray array(JSONObject v,String name){JSONArray a=v.optJSONArray(name);return a==null?new JSONArray():a;}
    void load(){
        if(!thread.isEmpty()){open(thread);return;}
        call("pet-agenda",activity.obj("action","inbox","query",search.getText().toString()),v->{if(v==null)return;rows.removeAllViews();JSONArray list=array(v,"conversations");int count=0;
            for(int i=0;i<list.length();i++){JSONObject c=list.optJSONObject(i);if(c==null)continue;if("unread".equals(filter)&&c.optInt("unread")==0||"manual".equals(filter)&&!c.optBoolean("manual")||"booked".equals(filter)&&array(c,"appointments").length()==0)continue;
                count++;LinearLayout card=card();text(card,c.optString("name")+(c.optInt("unread")>0?" · "+c.optInt("unread")+" nuevos":""),18,activity.INK,true);JSONObject last=c.optJSONObject("last");if(last!=null)text(card,last.optString("text"),13,activity.MUTED,false);text(card,c.optBoolean("manual")?"Atención manual":c.optString("stage").isEmpty()?"Bot activo":"Flujo de cita en curso",12,activity.PALE,true);activity.button(card,"Abrir conversación",()->open(c.optString("id")));
            }if(count==0)text(rows,"No hay conversaciones en este filtro",14,activity.MUTED,false);
        });
    }
    private void open(String id){thread=id;call("pet-agenda",activity.obj("action","inboxThread","id",id),v->{if(v==null)return;rows.removeAllViews();activity.button(rows,"Volver a conversaciones",()->{thread="";load();});
        boolean manual=v.optBoolean("manual");activity.button(rows,manual?"Reactivar bot":"Atender manualmente",()->mutate(activity.obj("action","inboxMode","id",id,"manual",!manual),id));activity.button(rows,"Marcar como leído",()->mutate(activity.obj("action","inboxRead","id",id),id));
        JSONArray msgs=array(v,"messages");for(int i=0;i<msgs.length();i++){JSONObject m=msgs.optJSONObject(i);if(m==null)continue;LinearLayout c=card();text(c,"in".equals(m.optString("direction"))?"Cliente":"TARS PET",12,activity.PALE,true);text(c,m.optString("text"),14,activity.INK,false);}
        EditText reply=new EditText(activity);reply.setHint("Escribir respuesta");rows.addView(reply);activity.button(rows,"Enviar por WhatsApp",()->{String value=reply.getText().toString().trim();if(value.isEmpty())return;new MaterialAlertDialogBuilder(activity).setTitle("Enviar mensaje").setMessage(value).setNegativeButton("Cancelar",null).setPositiveButton("Enviar",(d,w)->mutate(activity.obj("action","inboxReply","id",id,"text",value,"requestId",UUID.randomUUID().toString()),id)).show();});
    });}
    private void mutate(JSONObject p,String id){call("pet-agenda",p,v->{if(v!=null){Toast.makeText(activity,v.optString("message"),Toast.LENGTH_SHORT).show();open(id);}});}
}
