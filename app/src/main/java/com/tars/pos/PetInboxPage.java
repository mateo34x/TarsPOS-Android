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
    private final LinearLayout tabs;
    private final Runnable searchTask=()->load();
    PetInboxPage(MainActivity a){
        super(a,"TARS PET · Inbox",a::closeInstallerPage);
        search=new EditText(a);search.setSingleLine(true);search.setHint("Dueño, mascota o teléfono");body.addView(PetUI.search(a,search));
        search.addTextChangedListener(new android.text.TextWatcher(){public void beforeTextChanged(CharSequence s,int a,int c,int f){}public void onTextChanged(CharSequence s,int a,int b,int c){if(thread.isEmpty()){activity.timer.removeCallbacks(searchTask);activity.timer.postDelayed(searchTask,300);}}public void afterTextChanged(android.text.Editable e){}});
        LinearLayout header=(LinearLayout)screen.getChildAt(0);header.addView(PetUI.iconButton(a,"down","Actualizar Inbox",this::load),new LinearLayout.LayoutParams(a.dp(44),a.dp(44)));
        tabs=new LinearLayout(a);renderTabs();
        body.addView(tabs);body.addView(status);rows=a.vertical();body.addView(rows);
    }
    private void renderTabs(){tabs.removeAllViews();String[] labels={"Todas","Nuevas","Manual","Citas"},keys={"all","unread","manual","booked"};for(int i=0;i<keys.length;i++){String value=keys[i];com.google.android.material.chip.Chip chip=PetUI.chip(activity,labels[i],filter.equals(value),()->{filter=value;thread="";renderTabs();load();});LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,-2,1);lp.rightMargin=activity.dp(3);tabs.addView(chip,lp);}}
    private void text(LinearLayout p,String s,int size,int color,boolean bold){p.addView(activity.text(s,size,color,bold));}
    private LinearLayout card(){return PetUI.card(activity,rows);}
    private JSONArray array(JSONObject v,String name){JSONArray a=v.optJSONArray(name);return a==null?new JSONArray():a;}
    void load(){
        if(!active())return;if(requestInFlight()){activity.timer.removeCallbacks(searchTask);activity.timer.postDelayed(searchTask,200);return;}if(!thread.isEmpty()){open(thread);return;}
        String q=search.getText().toString();call("pet-agenda",activity.obj("action","inbox","query",q),v->{if(v==null||!q.equals(search.getText().toString())||!thread.isEmpty())return;rows.removeAllViews();JSONArray list=array(v,"conversations");int count=0;
            for(int i=0;i<list.length();i++){JSONObject c=list.optJSONObject(i);if(c==null)continue;if("unread".equals(filter)&&c.optInt("unread")==0||"manual".equals(filter)&&!c.optBoolean("manual")||"booked".equals(filter)&&array(c,"appointments").length()==0)continue;
                count++;LinearLayout card=card();text(card,c.optString("name")+(c.optInt("unread")>0?" · "+c.optInt("unread")+" nuevos":""),18,activity.INK,true);JSONObject last=c.optJSONObject("last");if(last!=null)text(card,last.optString("text"),13,activity.MUTED,false);text(card,c.optBoolean("manual")?"Atención manual":c.optString("stage").isEmpty()?"Bot activo":"Flujo de cita en curso",12,activity.PALE,true);card.setOnClickListener(w->open(c.optString("id")));card.setContentDescription(c.optString("name")+", abrir conversación");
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
