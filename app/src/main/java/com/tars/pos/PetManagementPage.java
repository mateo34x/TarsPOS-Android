package com.tars.pos;

import android.view.View;
import android.widget.*;
import android.text.InputType;
import com.google.android.material.dialog.MaterialAlertDialogBuilder;
import org.json.*;
import java.text.SimpleDateFormat;
import java.util.*;

final class PetManagementPage extends InstallerPage {
    private final boolean cashier;
    private final LinearLayout results;
    private final EditText query;
    private JSONObject snapshot;
    PetManagementPage(MainActivity a,boolean cashier){
        super(a,cashier?"TARS Pet · Caja":"TARS Pet · Clientes",a::closeInstallerPage);
        this.cashier=cashier;
        query=field("Buscar cliente, teléfono o mascota","",false);
        if(!cashier){body.addView(query);button(body,"Buscar",this::load);button(body,"Nuevo cliente",()->owner(null));}
        button(body,"Actualizar",this::load);
        body.addView(status);results=a.vertical();body.addView(results);
    }
    private void button(LinearLayout parent,String title,Runnable action){
        android.widget.Button b=new android.widget.Button(activity);b.setText(title);b.setAllCaps(false);b.setOnClickListener(v->action.run());parent.addView(b);
    }
    private EditText field(String hint,String value,boolean number){
        EditText e=new EditText(activity);e.setHint(hint);e.setText(value);e.setSingleLine(true);
        e.setInputType(number?InputType.TYPE_CLASS_NUMBER:InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);return e;
    }
    private String val(EditText e){return e.getText().toString().trim();}
    private long number(EditText e){String v=val(e);return v.isEmpty()?0:Long.parseLong(v);}
    private void label(LinearLayout parent,String value){TextView t=activity.text(value,15,activity.INK,false);t.setPadding(0,activity.dp(8),0,activity.dp(8));parent.addView(t);}
    private JSONArray rows(JSONObject o,String k){JSONArray a=o==null?null:o.optJSONArray(k);return a==null?new JSONArray():a;}
    private String cop(long v){return "$ "+String.format(new Locale("es","CO"),"%,d",v);}
    private String date(long v){if(v<=0)return "Sin visita registrada";SimpleDateFormat f=new SimpleDateFormat("dd/MM/yyyy",new Locale("es","CO"));f.setTimeZone(TimeZone.getTimeZone("America/Bogota"));return f.format(new Date(v));}
    void load(){call("pet-agenda",activity.obj("action","management","query",val(query)),v->{if(v!=null){snapshot=v;render();}});}
    private void mutate(JSONObject payload){call("pet-agenda",payload,v->{if(v!=null){Toast.makeText(activity,v.optString("message"),Toast.LENGTH_SHORT).show();load();}});}
    private void render(){
        results.removeAllViews();
        if(cashier){
            JSONObject sh=snapshot.optJSONObject("current");
            if(sh==null){label(results,"Caja cerrada");button(results,"Abrir caja",()->cashDialog(null));}
            else{
                label(results,"Caja abierta · ventas "+cop(sh.optLong("total"))+"\nEfectivo "+cop(sh.optLong("cash"))+" · Transferencias "+cop(sh.optLong("transfer"))+"\nEfectivo esperado "+cop(sh.optLong("expectedCash")));
                button(results,"Cerrar caja",()->cashDialog(sh));
                JSONArray sales=rows(sh,"sales");for(int i=0;i<sales.length();i++){JSONObject sale=sales.optJSONObject(i);if(sale!=null)label(results,sale.optString("pet")+" · "+sale.optString("service")+" · "+cop(sale.optLong("total")));}
            }
            label(results,"Servicios pendientes de cobro ("+snapshot.optInt("dueCount")+")");
            JSONArray due=rows(snapshot,"due");for(int i=0;i<due.length();i++){JSONObject a=due.optJSONObject(i);if(a==null)continue;button(results,a.optString("pet")+" · "+a.optString("service")+" · "+cop(a.optLong("price")),()->checkout(a));}
            label(results,"Últimos cierres");
            JSONArray shifts=rows(snapshot,"shifts");for(int i=0;i<shifts.length();i++){JSONObject x=shifts.optJSONObject(i);if(x!=null&&x.has("closed"))label(results,date(x.optLong("closed"))+" · Ventas "+cop(x.optLong("total"))+" · Diferencia "+cop(x.optLong("difference")));}
        }else{
            label(results,"Clientes encontrados: "+snapshot.optInt("ownerCount"));
            JSONArray owners=rows(snapshot,"owners");for(int i=0;i<owners.length();i++){JSONObject o=owners.optJSONObject(i);if(o==null)continue;
                label(results,o.optString("name")+" · "+o.optString("phone"));
                button(results,"Editar cliente",()->owner(o));button(results,"Agregar mascota",()->pet(o,null));
                JSONArray pets=rows(o,"pets");for(int j=0;j<pets.length();j++){JSONObject p=pets.optJSONObject(j);if(p==null)continue;
                    label(results,p.optString("name")+" · "+p.optString("breed")+" · "+date(p.optLong("lastVisit")));
                    button(results,"Historial de "+p.optString("name"),()->history(p));
                    button(results,"Editar mascota",()->pet(o,p));button(results,"Registrar servicio realizado",()->service(p));
                }
            }
        }
    }
    private void form(String title,LinearLayout fields,Runnable save){
        new MaterialAlertDialogBuilder(activity).setTitle(title).setView(fields).setNegativeButton("Cancelar",null).setPositiveButton("Guardar",(d,w)->{try{save.run();}catch(Exception e){Toast.makeText(activity,"Revisa los datos",Toast.LENGTH_LONG).show();}}).show();
    }
    private LinearLayout fields(EditText... values){LinearLayout l=activity.vertical();l.setPadding(activity.dp(18),0,activity.dp(18),0);for(EditText e:values)l.addView(e);return l;}
    private String str(JSONObject o,String k){return o==null?"":o.optString(k,"");}
    private void owner(JSONObject o){
        EditText name=field("Nombre",str(o,"name"),false),phone=field("Teléfono",str(o,"phone"),false),notes=field("Notas",str(o,"notes"),false);
        form("Ficha del cliente",fields(name,phone,notes),()->{JSONObject p=activity.obj("action","saveOwner","name",val(name),"phone",val(phone),"notes",val(notes));if(o!=null)p=activity.obj("action","saveOwner","ownerUid",o.optString("uid"),"name",val(name),"phone",val(phone),"notes",val(notes));mutate(p);});
    }
    private void pet(JSONObject o,JSONObject p){
        EditText name=field("Nombre mascota",str(p,"name"),false),breed=field("Raza",str(p,"breed"),false),size=field("Tamaño",str(p,"size"),false),notes=field("Notas / comportamiento",str(p,"notes"),false),allergies=field("Alergias",str(p,"allergies"),false),days=field("Frecuencia en días",p==null?"30":String.valueOf(p.optInt("intervalDays",30)),true);
        form("Ficha de mascota",fields(name,breed,size,notes,allergies,days),()->{JSONObject payload=activity.obj("action","savePet","ownerUid",o.optString("uid"),"name",val(name),"breed",val(breed),"size",val(size),"notes",val(notes),"allergies",val(allergies),"intervalDays",number(days));if(p!=null)try{payload.put("petUid",p.optString("uid"));}catch(JSONException e){throw new IllegalArgumentException(e);}mutate(payload);});
    }
    private void history(JSONObject p){call("pet-agenda",activity.obj("action","petHistory","petUid",p.optString("uid")),v->{if(v==null)return;JSONObject profile=v.optJSONObject("pet");StringBuilder s=new StringBuilder("Última visita: "+date(profile==null?0:profile.optLong("lastVisit"))+"\nPróxima sugerida: "+str(profile,"nextSuggested")+"\n\n");JSONArray a=rows(v,"history");for(int i=0;i<a.length();i++){JSONObject x=a.optJSONObject(i);if(x!=null)s.append(x.optString("date")+" · "+x.optString("service")+" · "+cop(x.optLong("price"))+"\n"+(x.optJSONObject("payment")==null?"Sin cobro":"Pagado")+"\n\n");}new MaterialAlertDialogBuilder(activity).setTitle(p.optString("name")).setMessage(s.toString()).setPositiveButton("Cerrar",null).show();});}
    private void service(JSONObject p){
        JSONArray options=rows(snapshot,"services");ArrayList<String> names=new ArrayList<>();for(int i=0;i<options.length();i++){JSONObject x=options.optJSONObject(i);if(x!=null)names.add(x.optString("name"));}
        if(names.isEmpty())return;
        new MaterialAlertDialogBuilder(activity).setTitle("Servicio ya realizado").setItems(names.toArray(new String[0]),(d,i)->{EditText price=field("Precio COP","",true),notes=field("Observaciones","",false);String id=UUID.randomUUID().toString();form(names.get(i),fields(price,notes),()->mutate(activity.obj("action","recordService","requestId",id,"petUid",p.optString("uid"),"service",names.get(i),"price",number(price),"observations",val(notes))));}).show();
    }
    private void cashDialog(JSONObject sh){EditText n=field(sh==null?"Base inicial COP":"Efectivo contado COP",sh==null?"0":"",true);form(sh==null?"Abrir caja":"Cerrar caja",fields(n),()->mutate(sh==null?activity.obj("action","openCash","opening",number(n)):activity.obj("action","closeCash","shiftId",sh.optString("id"),"counted",number(n))));}
    private void checkout(JSONObject a){
        EditText c=field("Efectivo COP",String.valueOf(a.optLong("price")),true),t=field("Transferencia COP","0",true);LinearLayout l=fields(c,t);CheckBox confirmed=new CheckBox(activity);confirmed.setText("Verifiqué la transferencia si aplica");l.addView(confirmed);
        form("Cobrar "+cop(a.optLong("price")),l,()->mutate(activity.obj("action","checkout","id",a.optString("id"),"cash",number(c),"transfer",number(t),"transferConfirmed",confirmed.isChecked())));
    }
}
