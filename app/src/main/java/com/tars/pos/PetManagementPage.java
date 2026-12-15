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
    private JSONObject snapshot,selectedService,pendingSale;
    private final Map<String,Integer> cart=new LinkedHashMap<>();
    private String method="cash",saleRequest=UUID.randomUUID().toString();
    private String recoveryKey="";
    static final int PROOF_CAMERA=8131;
    private String proof="";
    private java.io.File cameraFile;
    private TextView proofLabel;
    private boolean processingProof;
    private void takeProof(){
        if(processingProof)return;
        try{
            java.io.File dir=new java.io.File(activity.getCacheDir(),"pet-proof");if(!dir.isDirectory()&&!dir.mkdirs())throw new java.io.IOException();
            if(cameraFile!=null)cameraFile.delete();cameraFile=java.io.File.createTempFile("capture-",".jpg",dir);
            android.net.Uri uri=androidx.core.content.FileProvider.getUriForFile(activity,activity.getPackageName()+".pet-proof",cameraFile);
            android.content.Intent intent=new android.content.Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE);intent.putExtra(android.provider.MediaStore.EXTRA_OUTPUT,uri);intent.setClipData(android.content.ClipData.newRawUri("Comprobante",uri));intent.addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION|android.content.Intent.FLAG_GRANT_WRITE_URI_PERMISSION);activity.startActivityForResult(intent,PROOF_CAMERA);
        }catch(Exception e){Toast.makeText(activity,"Cámara no disponible",Toast.LENGTH_LONG).show();}
    }
    void proofCaptured(boolean ok){
        final java.io.File file=cameraFile;cameraFile=null;if(file==null)return;if(!ok){file.delete();return;}processingProof=true;
        new Thread(()->{String value="";try{
            if(file.length()<=0||file.length()>32L*1024*1024)throw new java.io.IOException();
            android.graphics.BitmapFactory.Options options=new android.graphics.BitmapFactory.Options();options.inJustDecodeBounds=true;android.graphics.BitmapFactory.decodeFile(file.getPath(),options);options.inSampleSize=1;while(Math.max(options.outWidth,options.outHeight)/options.inSampleSize>1600)options.inSampleSize*=2;options.inJustDecodeBounds=false;
            android.graphics.Bitmap bitmap=android.graphics.BitmapFactory.decodeFile(file.getPath(),options);if(bitmap==null)throw new java.io.IOException();
            for(int quality:new int[]{85,65,45,25}){java.io.ByteArrayOutputStream out=new java.io.ByteArrayOutputStream();bitmap.compress(android.graphics.Bitmap.CompressFormat.JPEG,quality,out);if(out.size()<=480000){value=android.util.Base64.encodeToString(out.toByteArray(),android.util.Base64.NO_WRAP);break;}}bitmap.recycle();
        }catch(Exception ignored){}finally{file.delete();}final String result=value;activity.runOnUiThread(()->{processingProof=false;if(!active())return;proof=result;if(proofLabel!=null)proofLabel.setText(proof.isEmpty()?"No se pudo preparar la foto. Repite.":"Comprobante capturado");});},"pet-payment-photo").start();
    }
    private void showProof(String saleId){
        call("pet-agenda",activity.obj("action","saleProof","saleId",saleId),v->{if(v==null)return;try{byte[] bytes=android.util.Base64.decode(v.optString("image"),android.util.Base64.DEFAULT);android.graphics.Bitmap bitmap=android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.length);if(bitmap==null)throw new IllegalArgumentException();ImageView image=new ImageView(activity);image.setImageBitmap(bitmap);image.setAdjustViewBounds(true);image.setScaleType(ImageView.ScaleType.FIT_CENTER);new MaterialAlertDialogBuilder(activity).setTitle("Comprobante de transferencia").setView(image).setPositiveButton("Cerrar",null).show();}catch(Exception e){Toast.makeText(activity,"Comprobante inválido",Toast.LENGTH_SHORT).show();}});
    }
    private int quantity(String id){Integer q=cart.get(id);return q==null?0:q;}
    private int unitCount(){int n=0;for(int q:cart.values())n+=q;return n;}
    private void restorePending(){try{String identity=session.host+"|"+session.pin+"|"+session.key+"|"+session.test;byte[] digest=java.security.MessageDigest.getInstance("SHA-256").digest(identity.getBytes(java.nio.charset.StandardCharsets.UTF_8));StringBuilder b=new StringBuilder();for(byte v:digest)b.append(String.format(Locale.US,"%02x",v&255));recoveryKey=b.toString();String raw=activity.getSharedPreferences("pet_cash_recovery",0).getString(recoveryKey,"");if(!raw.isEmpty())pendingSale=new JSONObject(raw);}catch(Exception e){recoveryKey="";}}
    private boolean persistPending(){return !recoveryKey.isEmpty()&&activity.getSharedPreferences("pet_cash_recovery",0).edit().putString(recoveryKey,pendingSale.toString()).commit();}
    private void clearPending(){if(!recoveryKey.isEmpty())activity.getSharedPreferences("pet_cash_recovery",0).edit().remove(recoveryKey).commit();}
    PetManagementPage(MainActivity a,boolean cashier){
        super(a,cashier?"TARS Pet · Caja":"TARS Pet · Clientes",a::closeInstallerPage);
        this.cashier=cashier;if(cashier)restorePending();
        query=field("Buscar cliente, teléfono o mascota","",false);
        if(!cashier){body.addView(query);button(body,"Buscar",this::load);button(body,"Nuevo cliente",()->owner(null));}
        button(body,"Actualizar",this::load);
        body.addView(status);results=a.vertical();body.addView(results);
    }
    private void button(LinearLayout parent,String title,Runnable action){
        activity.button(parent,title,action);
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
    void load(){call("pet-agenda",activity.obj("action","management","query",val(query),"revision",snapshot==null?"":snapshot.optString("revision")),v->{if(v!=null&&!v.optBoolean("unchanged")){if(snapshot==null||!MainActivity.sameJson(snapshot,v,false)){snapshot=v;render();}}});}
    private void mutate(JSONObject payload){call("pet-agenda",payload,v->{if(v!=null){Toast.makeText(activity,v.optString("message"),Toast.LENGTH_SHORT).show();load();}});}
    private void render(){
        results.removeAllViews();
        if(cashier){
            renderCash();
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
    private LinearLayout card(LinearLayout parent){LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.bottomMargin=activity.dp(10);return activity.cardInto(parent,activity.PANEL,p,null);}
    private long total(){long n=selectedService==null?0:selectedService.optLong("price");JSONArray products=rows(snapshot,"products");for(int i=0;i<products.length();i++){JSONObject p=products.optJSONObject(i);if(p!=null)n+=p.optLong("price")*quantity(p.optString("id"));}return n;}
    private void renderCash(){
        JSONObject sh=snapshot.optJSONObject("current");LinearLayout shiftCard=card(results);
        label(shiftCard,sh==null?"Caja cerrada":"Caja abierta · "+cop(sh.optLong("total")));
        if(sh==null)button(shiftCard,"Abrir caja",()->cashDialog(null));
        else{label(shiftCard,"Base "+cop(sh.optLong("opening"))+" · Efectivo "+cop(sh.optLong("cash"))+"\nTransferencias "+cop(sh.optLong("transfer"))+" · Esperado "+cop(sh.optLong("expectedCash")));if(pendingSale==null)button(shiftCard,"Cerrar caja",()->cashDialog(sh));}
        if(pendingSale!=null){LinearLayout recovery=card(results);label(recovery,"Venta pendiente de confirmar. Reintenta la solicitud original para evitar duplicados.");button(recovery,"Reintentar venta original",this::submitPending);return;}
        LinearLayout hero=card(results);hero.setBackground(activity.bg(activity.PALE,24));hero.addView(activity.text("Total de la venta",16,activity.DARK,true));hero.addView(activity.text(cop(total()),36,activity.DARK,true));hero.addView(activity.text(unitCount()+" productos"+(selectedService==null?"":" · 1 servicio"),13,activity.DARK,false));
        label(results,"Servicios pendientes de cobro ("+snapshot.optInt("dueCount")+")");
        if(selectedService!=null)button(results,"Quitar "+selectedService.optString("pet")+" del carrito",()->{selectedService=null;render();});
        JSONArray due=rows(snapshot,"due");for(int i=0;i<due.length();i++){JSONObject a=due.optJSONObject(i);if(a==null)continue;LinearLayout c=card(results);label(c,a.optString("pet")+" · "+a.optString("service")+" · "+cop(a.optLong("price")));button(c,selectedService!=null&&selectedService.optString("id").equals(a.optString("id"))?"Servicio seleccionado":"Agregar servicio",()->{selectedService=a;render();});}
        label(results,"Productos");button(results,"Gestionar catálogo / inventario",this::catalogDialog);
        JSONArray products=rows(snapshot,"products");
        for(int i=0;i<products.length();i++){JSONObject p=products.optJSONObject(i);if(p==null||!p.optBoolean("active",true))continue;String id=p.optString("id");int q=quantity(id);LinearLayout c=card(results);
            label(c,p.optString("name")+" · "+cop(p.optLong("price"))+"\nStock: "+p.optInt("stock"));LinearLayout controls=new LinearLayout(activity);controls.setGravity(android.view.Gravity.CENTER_VERTICAL);
            android.widget.Button minus=activity.control("−",()->{if(q<=1)cart.remove(id);else cart.put(id,q-1);render();});minus.setEnabled(q>0);controls.addView(minus,new LinearLayout.LayoutParams(0,activity.dp(44),1));
            TextView count=activity.text(String.valueOf(q),19,activity.INK,true);count.setGravity(android.view.Gravity.CENTER);controls.addView(count,new LinearLayout.LayoutParams(0,-2,1));
            android.widget.Button plus=activity.control("+",()->{cart.put(id,q+1);render();});plus.setEnabled(q<Math.min(1000,p.optInt("stock")));controls.addView(plus,new LinearLayout.LayoutParams(0,activity.dp(44),1));c.addView(controls);
        }
        if(products.length()==0)label(results,"Añade tu primer producto al catálogo.");
        button(results,"Vaciar selección",()->{cart.clear();selectedService=null;render();});
        label(results,"Método de pago");LinearLayout methods=new LinearLayout(activity);String[] ids={"cash","transfer","mixed"},names={"Efectivo","Transferencia","Mixto"};
        for(int i=0;i<3;i++){String value=ids[i];boolean selected=method.equals(value);LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-2,1);p.setMargins(activity.dp(2),0,activity.dp(2),activity.dp(8));LinearLayout c=activity.cardInto(methods,selected?activity.PALE:activity.PANEL,p,()->{method=value;render();});TextView label=activity.text(names[i],12,selected?activity.DARK:activity.INK,true);label.setGravity(android.view.Gravity.CENTER);c.addView(label);}results.addView(methods);
        if(sh!=null&&(total()>0||selectedService!=null))button(results,"Registrar venta · "+cop(total()),()->pay(sh));
        if(sh!=null){label(results,"Movimientos del turno");JSONArray sales=rows(sh,"sales");for(int i=0;i<sales.length();i++){JSONObject x=sales.optJSONObject(i);if(x==null)continue;LinearLayout c=card(results);label(c,x.optString("service")+" · "+x.optString("pet")+" · "+cop(x.optLong("total"))+"\n"+x.optString("method")+" · Efectivo "+cop(x.optLong("cash"))+" · Transferencia "+cop(x.optLong("transfer")));if(!x.optString("proofDigest","").isEmpty()&&!x.isNull("proofDigest"))button(c,"Ver comprobante",()->showProof(x.optString("id")));JSONArray items=rows(x,"items");for(int k=0;k<items.length();k++){JSONObject item=items.optJSONObject(k);if(item!=null)label(c,item.optInt("quantity")+" × "+item.optString("name"));}}}
        label(results,"Últimos cierres");JSONArray shifts=rows(snapshot,"shifts");for(int i=0;i<shifts.length();i++){JSONObject x=shifts.optJSONObject(i);if(x!=null&&x.has("closed"))label(card(results),date(x.optLong("closed"))+" · Ventas "+cop(x.optLong("total"))+" · Diferencia "+cop(x.optLong("difference")));}
    }
    private void catalogDialog(){
        JSONArray products=rows(snapshot,"products");ArrayList<JSONObject> list=new ArrayList<>();ArrayList<String> names=new ArrayList<>();names.add("+ Añadir producto");for(int i=0;i<products.length();i++){JSONObject p=products.optJSONObject(i);if(p!=null){list.add(p);names.add(p.optString("name")+" · "+cop(p.optLong("price"))+" · Stock "+p.optInt("stock"));}}
        new MaterialAlertDialogBuilder(activity).setTitle("Productos").setItems(names.toArray(new String[0]),(d,i)->productEditor(i==0?null:list.get(i-1))).show();
    }
    private void productEditor(JSONObject p){EditText name=field("Nombre",str(p,"name"),false),price=field("Precio COP",str(p,"price"),true),stock=field("Stock",p==null?"0":str(p,"stock"),true);LinearLayout l=fields(name,price,stock);CheckBox active=new CheckBox(activity);active.setText("Disponible para venta");active.setChecked(p==null||p.optBoolean("active",true));l.addView(active);
        form("Producto",l,()->{JSONObject data=activity.obj("action","saveProduct","name",val(name),"price",number(price),"stock",number(stock),"active",active.isChecked());if(p!=null)try{data.put("productId",p.optString("id"));data.put("revision",p.optInt("revision"));}catch(JSONException e){throw new IllegalArgumentException(e);}mutate(data);});}
    private void pay(JSONObject shift){
        if(!method.equals("cash")&&(snapshot.optJSONObject("capabilities")==null||!snapshot.optJSONObject("capabilities").optBoolean("paymentProof"))){Toast.makeText(activity,"Actualiza el servidor PET para guardar comprobantes",Toast.LENGTH_LONG).show();return;}proof="";proofLabel=null;long total=total();EditText tender=field("Efectivo recibido COP",method.equals("cash")?String.valueOf(total):"",true),transfer=field("Transferencia COP","",true);LinearLayout l=activity.vertical();l.setPadding(activity.dp(18),0,activity.dp(18),0);label(l,"Total "+cop(total));if(method.equals("mixed"))l.addView(transfer);if(!method.equals("transfer"))l.addView(tender);CheckBox verified=new CheckBox(activity);verified.setText("Confirmé el ingreso en la cuenta bancaria");if(!method.equals("cash")){proofLabel=activity.text("Sin comprobante",14,activity.MUTED,false);l.addView(proofLabel);button(l,"Tomar foto del comprobante",this::takeProof);l.addView(verified);}
        TextView change=activity.text("",15,activity.INK,true);l.addView(change);android.text.TextWatcher watch=new android.text.TextWatcher(){public void beforeTextChanged(CharSequence s,int a,int c,int f){}public void onTextChanged(CharSequence s,int a,int b,int c){try{long t=method.equals("transfer")?total:method.equals("mixed")?number(transfer):0;long due=total-t;change.setText("Efectivo requerido "+cop(due)+" · Cambio "+cop(Math.max(0,number(tender)-due)));}catch(Exception ignored){}}public void afterTextChanged(android.text.Editable e){}};tender.addTextChangedListener(watch);transfer.addTextChangedListener(watch);
        androidx.appcompat.app.AlertDialog dialog=new MaterialAlertDialogBuilder(activity).setTitle("Confirmar "+methodLabel()).setView(l).setNegativeButton("Cancelar",null).setPositiveButton("Registrar",null).create();dialog.show();dialog.getButton(-1).setOnClickListener(v->{try{long t=method.equals("transfer")?total:method.equals("mixed")?number(transfer):0;long c=total-t;if(c<0||t<0||(method.equals("mixed")&&(t==0||c==0))||(!method.equals("transfer")&&number(tender)<c)||(t>0&&(!verified.isChecked()||proof.isEmpty()||processingProof)))throw new IllegalArgumentException();JSONArray items=new JSONArray();JSONArray products=rows(snapshot,"products");for(int i=0;i<products.length();i++){JSONObject p=products.optJSONObject(i);if(p==null)continue;int q=quantity(p.optString("id"));if(q>0)items.put(activity.obj("id",p.optString("id"),"quantity",q,"price",p.optLong("price")));}pendingSale=activity.obj("action",selectedService==null?"productSale":"checkout","id",selectedService==null?"":selectedService.optString("id"),"requestId",saleRequest,"shiftId",shift.optString("id"),"items",items,"cash",c,"transfer",t,"transferConfirmed",t==0||verified.isChecked(),"proofRequired",true,"proof",t>0?proof:"");if(!persistPending()){pendingSale=null;throw new IllegalStateException("No se pudo guardar la recuperación de venta");}dialog.dismiss();render();submitPending();}catch(Exception e){Toast.makeText(activity,"Revisa importes y verificación bancaria",Toast.LENGTH_LONG).show();}});
    }
    private String methodLabel(){return method.equals("cash")?"efectivo":method.equals("transfer")?"transferencia":"pago mixto";}
    private void submitPending(){if(pendingSale==null)return;call("pet-agenda",pendingSale,v->{if(v!=null){clearPending();pendingSale=null;selectedService=null;cart.clear();proof="";method="cash";saleRequest=UUID.randomUUID().toString();Toast.makeText(activity,v.optString("message"),Toast.LENGTH_LONG).show();load();}});}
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
