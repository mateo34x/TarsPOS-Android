package com.tars.pos;
import org.json.*;
final class DesignFixtures {
 static JSONObject o(Object... pairs){JSONObject j=new JSONObject();try{for(int i=0;i<pairs.length;i+=2)j.put((String)pairs[i],pairs[i+1]);}catch(JSONException e){throw new IllegalStateException(e);}return j;}
 static JSONArray a(Object... values){JSONArray j=new JSONArray();for(Object v:values)j.put(v);return j;}
 static final long NOW=System.currentTimeMillis();
 static JSONObject order(int id,String name,String state,String status,String payment,long total){return o("id",String.valueOf(id),"name",name,"state",state,"status",status,"payment",payment,"total",total,"source",id%2==0?"pos":"whatsapp","createdAt",NOW-id%10*60000,"confirmedAt",NOW-60000,"delivery","pickup","printStatus","sent","items",a(o("name","Arroz especial","qty",2)),"cashAmount",15000,"transferAmount",total-15000,"cashPending",0,"phone","0000000000");}
 static JSONObject dashboard(String filter,String day){
 JSONArray products=a(o("name","Arroz personal","price",18000,"active",true),o("name","Arroz especial","price",32000,"active",true),o("name","Arroz familiar","price",55000,"active",true),o("name","Bebida","price",5000,"active",true));
 JSONArray all=a(order(104,"Cliente Ana","pending","Pendiente","cash",36000),order(103,"Cliente Luis","preparing","En preparación","mixed",64000),order(102,"Cliente Sara","dispatched","Despachado","transfer",55000),order(101,"Cliente Demo","delivered","Entregado","cash",18000));
 JSONArray orders=new JSONArray();for(int i=0;i<all.length();i++){JSONObject x=all.optJSONObject(i);String state=x.optString("state");if(filter.equals("all")||filter.equals("reprint")||filter.equals(state)||filter.equals("active")&&!state.equals("delivered")||filter.equals("finished")&&state.equals("delivered")||filter.equals("kitchen")&&state.equals("preparing"))orders.put(x);}
 return o("pilot",true,"schema",2,"deployment","commercial","businessName","TARS · Demo","online",true,"enabled",true,"mode","manual","catalogRevision",1,"products",products,"orders",orders,"offset",0,"matching",orders.length(),"limit",20,"nextOffset",JSONObject.NULL,"sales",428000,"salesCount",12,"whatsappSales",268000,"posSales",160000,"stateCounts",o("pending",4,"preparing",2,"dispatched",1),"businessService",o("open",true),"printerMode","usb","staff",a(o("id","Demo","role","cajero")),"report",o("day",day,"sales",428000,"salesCount",12,"cashSales",160000,"transferSales",268000,"posSales",160000,"whatsappSales",268000,"cancelled",1,"units",a(6,4,2,3)));
 }
 static JSONObject response(String endpoint,JSONObject payload){
 if(endpoint.equals("inbox")){JSONArray messages=a(o("direction","in","text","Hola, quisiera hacer un pedido.","at",NOW-120000),o("direction","out","text","¡Hola! ¿Qué deseas ordenar?","at",NOW-60000));return o("conversations",a(o("id","demo-1","name","Cliente Ana","assigned","customer","at",NOW,"messages",messages),o("id","demo-2","name","Cliente Luis","automated",true,"at",NOW-300000,"messages",messages)),"messages",messages,"message","Demostración");}
 if(endpoint.equals("intelligence-status"))return o("configured",true,"enabled",true,"used",84,"limit",1080,"metrics",o("total",12540,"input",8400,"output",4140,"routing",o("ai",84,"local",0,"clarify",3)));
 if(endpoint.equals("server-control"))return o("running",true,"serverState","running","whatsapp","receiving","database",true,"api",true,"printer",o("detected",true),"central",o("linked",true));
 if(endpoint.equals("business-settings"))return o("name","TARS Demo","businessName","TARS Demo","address","Dirección ficticia","deliveryMode","manual");
 if(endpoint.equals("emergency-alert"))return o("enabled",false,"waitSeconds",60,"configured",false);
 return o("ok",true,"message","Design Lab · acción sin efectos reales");
 }
}