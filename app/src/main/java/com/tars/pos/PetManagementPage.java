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
    private final String intakeMode;
    private final LinearLayout results;
    private final EditText query;
    private JSONObject snapshot,selectedService,pendingSale;
    private int page=0;
    private boolean shiftExpanded=false,incomeExpanded=true,movementsExpanded=false;
    private final Runnable searchTask=()->load();
    private final Map<String,Integer> cart=new LinkedHashMap<>();
    private String method="cash",saleRequest=UUID.randomUUID().toString();
    private String recoveryKey="";
    static final int PROOF_CAMERA=8131;
    private String proof="",deliveryPhoto="";
    private boolean capturingDelivery;
    private TextView deliveryLabel;
    private final Map<String,android.graphics.Bitmap> clientPhotos=new HashMap<>();
    private java.io.File cameraFile;
    private TextView proofLabel;
    private boolean processingProof;
    private void takeDelivery(){capturingDelivery=true;takeProof();}
    private void takeBankProof(){capturingDelivery=false;takeProof();}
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
        final java.io.File file=cameraFile;cameraFile=null;if(file==null)return;if(!ok){file.delete();return;}processingProof=true;final boolean finalPhoto=capturingDelivery;
        new Thread(()->{String value="";try{
            if(file.length()<=0||file.length()>32L*1024*1024)throw new java.io.IOException();
            android.graphics.BitmapFactory.Options options=new android.graphics.BitmapFactory.Options();options.inJustDecodeBounds=true;android.graphics.BitmapFactory.decodeFile(file.getPath(),options);options.inSampleSize=1;while(Math.max(options.outWidth,options.outHeight)/options.inSampleSize>1600)options.inSampleSize*=2;options.inJustDecodeBounds=false;
            android.graphics.Bitmap bitmap=android.graphics.BitmapFactory.decodeFile(file.getPath(),options);if(bitmap==null)throw new java.io.IOException();
            for(int quality:new int[]{85,65,45,25}){java.io.ByteArrayOutputStream out=new java.io.ByteArrayOutputStream();bitmap.compress(android.graphics.Bitmap.CompressFormat.JPEG,quality,out);if(out.size()<=(finalPhoto?180000:480000)){value=android.util.Base64.encodeToString(out.toByteArray(),android.util.Base64.NO_WRAP);break;}}bitmap.recycle();
        }catch(Exception ignored){}finally{file.delete();}final String result=value;activity.runOnUiThread(()->{processingProof=false;if(!active())return;if(finalPhoto){deliveryPhoto=result;if(deliveryLabel!=null)deliveryLabel.setText(result.isEmpty()?"Repite la foto final":"Foto final capturada");}else{proof=result;if(proofLabel!=null)proofLabel.setText(proof.isEmpty()?"No se pudo preparar la foto. Repite.":"Comprobante capturado");}});},"pet-payment-photo").start();
    }
    private void showProof(String saleId){
        call("pet-agenda",activity.obj("action","saleProof","saleId",saleId),v->{if(v==null)return;try{byte[] bytes=android.util.Base64.decode(v.optString("image"),android.util.Base64.DEFAULT);android.graphics.Bitmap bitmap=android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.length);if(bitmap==null)throw new IllegalArgumentException();ImageView image=new ImageView(activity);image.setImageBitmap(bitmap);image.setAdjustViewBounds(true);image.setScaleType(ImageView.ScaleType.FIT_CENTER);new MaterialAlertDialogBuilder(activity).setTitle("Comprobante de transferencia").setView(image).setPositiveButton("Cerrar",null).show();}catch(Exception e){Toast.makeText(activity,"Comprobante inválido",Toast.LENGTH_SHORT).show();}});
    }
    private int quantity(String id){Integer q=cart.get(id);return q==null?0:q;}
    private int unitCount(){int n=0;for(int q:cart.values())n+=q;return n;}
    private void restorePending(){try{String identity=session.host+"|"+session.pin+"|"+session.key+"|"+session.test;byte[] digest=java.security.MessageDigest.getInstance("SHA-256").digest(identity.getBytes(java.nio.charset.StandardCharsets.UTF_8));StringBuilder b=new StringBuilder();for(byte v:digest)b.append(String.format(Locale.US,"%02x",v&255));recoveryKey=b.toString();String raw=activity.getSharedPreferences("pet_cash_recovery",0).getString(recoveryKey,"");if(!raw.isEmpty())pendingSale=new JSONObject(raw);}catch(Exception e){recoveryKey="";}}
    private boolean persistPending(){return !recoveryKey.isEmpty()&&activity.getSharedPreferences("pet_cash_recovery",0).edit().putString(recoveryKey,pendingSale.toString()).commit();}
    private void clearPending(){if(!recoveryKey.isEmpty())activity.getSharedPreferences("pet_cash_recovery",0).edit().remove(recoveryKey).commit();}
    PetManagementPage(MainActivity a,boolean cashier){this(a,cashier,null);}
    PetManagementPage(MainActivity a,boolean cashier,JSONObject initialService){this(a,cashier,initialService,"");}
    PetManagementPage(MainActivity a,boolean cashier,JSONObject initialService,String intakeMode){
        super(a,cashier?"TARS Pet · Caja":intakeMode.isEmpty()?"TARS Pet · Clientes":intakeMode,a::closeInstallerPage);
        this.cashier=cashier;this.intakeMode=intakeMode;this.selectedService=initialService;if(cashier)restorePending();
        query=field("Buscar cliente, teléfono o mascota","",false);
        if(!cashier){LinearLayout header=(LinearLayout)screen.getChildAt(0);header.addView(PetUI.iconButton(a,"person","Nuevo cliente",()->owner(null)),new LinearLayout.LayoutParams(a.dp(44),a.dp(44)));body.addView(PetUI.search(a,query));query.addTextChangedListener(new android.text.TextWatcher(){public void beforeTextChanged(CharSequence s,int start,int count,int after){}public void onTextChanged(CharSequence s,int start,int before,int count){page=0;activity.timer.removeCallbacks(searchTask);activity.timer.postDelayed(searchTask,300);}public void afterTextChanged(android.text.Editable e){}});}else{LinearLayout header=(LinearLayout)screen.getChildAt(0);header.addView(PetUI.iconButton(a,"more","Ingresos y estadísticas",this::showIncome),new LinearLayout.LayoutParams(a.dp(44),a.dp(44)));header.addView(PetUI.iconButton(a,"down","Actualizar caja",this::load),new LinearLayout.LayoutParams(a.dp(44),a.dp(44)));}
        body.addView(status);results=a.vertical();body.addView(results);
    }
    private void button(LinearLayout parent,String title,Runnable action){
        parent.addView(PetUI.action(activity,title,"right",false,action),new LinearLayout.LayoutParams(-1,activity.dp(44)));
    }
    private EditText field(String hint,String value,boolean number){
        EditText e=new EditText(activity);e.setHint(hint);e.setText(value);e.setSingleLine(true);
        e.setInputType(number?InputType.TYPE_CLASS_NUMBER:InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);return e;
    }
    private String val(EditText e){return e.getText().toString().trim();}
    private long number(EditText e){String v=val(e);return v.isEmpty()?0:Long.parseLong(v);}
    private void label(LinearLayout parent,String value){TextView t=activity.text(value,15,activity.INK,false);t.setPadding(0,activity.dp(8),0,activity.dp(8));parent.addView(t);}
    private JSONArray rows(JSONObject o,String k){JSONArray a=o==null?null:o.optJSONArray(k);return a==null?new JSONArray():a;}
    private String cop(long v){return PetUI.cop(v);}
    private String date(long v){if(v<=0)return "Sin visita registrada";SimpleDateFormat f=new SimpleDateFormat("dd/MM/yyyy",new Locale("es","CO"));f.setTimeZone(TimeZone.getTimeZone("America/Bogota"));return f.format(new Date(v));}
    void load(){if(!active())return;if(requestInFlight()){activity.timer.removeCallbacks(searchTask);activity.timer.postDelayed(searchTask,200);return;}String search=val(query);int requested=page;call("pet-agenda",activity.obj("action","management","query",search,"offset",cashier?0:requested*10,"limit",cashier?100:10,"revision",snapshot==null?"":snapshot.optString("revision")),v->{if(!search.equals(val(query))||requested!=page)return;if(v!=null&&!v.optBoolean("unchanged")){snapshot=v;page=v.optInt("offset")/10;render();}}); }
    private void mutate(JSONObject payload){call("pet-agenda",payload,v->{if(v!=null){Toast.makeText(activity,v.optString("message"),Toast.LENGTH_SHORT).show();load();}});}
    private void render(){
        results.removeAllViews();
        if(cashier){
            renderCash();
        }else{
            if(!intakeMode.isEmpty())label(results,"Selecciona una mascota o agrega un cliente con el botón superior.");
            label(results,"Clientes encontrados: "+snapshot.optInt("ownerCount"));
            JSONArray owners=rows(snapshot,"owners");for(int i=0;i<owners.length();i++){JSONObject o=owners.optJSONObject(i);if(o==null)continue;
                JSONArray pets=rows(o,"pets");if(pets.length()==0){LinearLayout c=card(results);label(c,o.optString("name"));button(c,"Agregar mascota",()->pet(o,null));button(c,"Editar cliente",()->owner(o));}for(int j=0;j<pets.length();j++){JSONObject p=pets.optJSONObject(j);if(p==null)continue;
                    clientCard(o,p);
                }
            }
            LinearLayout pager=new LinearLayout(activity);pager.setGravity(android.view.Gravity.CENTER_VERTICAL);ImageButton prev=PetUI.iconButton(activity,"left","Página anterior",()->{page=Math.max(0,page-1);load();});prev.setEnabled(page>0);prev.setAlpha(page>0?1f:0.35f);pager.addView(prev,new LinearLayout.LayoutParams(activity.dp(44),activity.dp(44)));TextView pageText=activity.text("Página "+(page+1)+" de "+Math.max(1,(snapshot.optInt("ownerCount")+9)/10),13,activity.MUTED,true);pageText.setGravity(android.view.Gravity.CENTER);pager.addView(pageText,new LinearLayout.LayoutParams(0,-2,1));ImageButton next=PetUI.iconButton(activity,"right","Página siguiente",()->{page++;load();});next.setEnabled(snapshot.optBoolean("hasMore"));next.setAlpha(next.isEnabled()?1f:0.35f);pager.addView(next,new LinearLayout.LayoutParams(activity.dp(44),activity.dp(44)));results.addView(pager);
        }
    }
    private String since(long at){if(at<=0)return "Sin servicio registrado";long d=Math.max(0,(System.currentTimeMillis()-at)/86400000);return d==0?"Hoy":d<30?"Hace "+d+(d==1?" día":" días"):"Hace "+(d/30)+(d/30==1?" mes":" meses");}
    private void clientCard(JSONObject o,JSONObject p){
        LinearLayout c=card(results),row=new LinearLayout(activity);row.setGravity(android.view.Gravity.TOP);c.addView(row);
        ImageView image=new ImageView(activity);image.setScaleType(ImageView.ScaleType.CENTER_CROP);image.setBackground(activity.bg(0xff302a43,14));image.setClipToOutline(true);image.setImageDrawable(PetUI.icon(p.optString("species","paw"),PetUI.ACCENT));row.addView(image,new LinearLayout.LayoutParams(activity.dp(94),activity.dp(104)));
        LinearLayout info=activity.vertical();info.setPadding(activity.dp(12),0,0,0);row.addView(info,new LinearLayout.LayoutParams(0,-2,1));
        info.addView(activity.text(p.optString("name"),21,activity.INK,true));info.addView(activity.text(p.optString("breed"),14,activity.MUTED,false));info.addView(activity.text(o.optString("name"),14,activity.INK,false));info.addView(activity.text(since(p.optLong("lastVisit")),13,activity.PALE,true));
        ImageButton menu=PetUI.iconButton(activity,"more","Acciones de "+p.optString("name"),()->{});row.addView(menu,new LinearLayout.LayoutParams(activity.dp(44),activity.dp(44)));menu.setOnClickListener(v->{PopupMenu popup=new PopupMenu(activity,menu);String[] titles={"Ver historial","Editar mascota","Editar cliente","Agregar mascota","Registrar servicio realizado"};for(int i=0;i<titles.length;i++)popup.getMenu().add(0,i,i,titles[i]);popup.setOnMenuItemClickListener(item->{switch(item.getItemId()){case 0:history(p);break;case 1:pet(o,p);break;case 2:owner(o);break;case 3:pet(o,null);break;case 4:service(p);break;default:return false;}return true;});popup.show();});
        String digest=p.optString("finalPhotoDigest");if(!digest.isEmpty()&&!p.isNull("finalPhotoDigest")){
            android.graphics.Bitmap cached=clientPhotos.get(digest);if(cached!=null)image.setImageBitmap(cached);else new Thread(()->{try{JSONObject v=activity.request("pet-agenda",activity.obj("action","petFinalPhoto","petUid",p.optString("uid")),session);byte[] b=android.util.Base64.decode(v.optString("image"),0);android.graphics.Bitmap bm=android.graphics.BitmapFactory.decodeByteArray(b,0,b.length);activity.runOnUiThread(()->{if(active()&&bm!=null){if(clientPhotos.size()>32)clientPhotos.clear();clientPhotos.put(digest,bm);image.setImageBitmap(bm);}});}catch(Exception ignored){}},"pet-client-photo").start();
        }
        LinearLayout.LayoutParams action=new LinearLayout.LayoutParams(-1,activity.dp(44));action.topMargin=activity.dp(12);c.addView(PetUI.action(activity,intakeMode.equals("Atención inmediata")?"Iniciar atención":"Agendar cita","calendar",true,()->{if(intakeMode.equals("Atención inmediata"))walkIn(p);else manualAppointment(p);}),action);
        button(c,"Atención inmediata",()->walkIn(p));
        if(p.optLong("lastVisit")>0 && System.currentTimeMillis()-p.optLong("lastVisit")>=p.optInt("intervalDays",30)*86400000L)button(c,"Recordar por WhatsApp",()->activity.confirm("Enviar recordatorio","Recomendar una nueva cita para "+p.optString("name"),()->mutate(activity.obj("action","returnReminder","petUid",p.optString("uid"),"requestId",UUID.randomUUID().toString()))));
    }
    private void showIncome(){
        if(snapshot==null)return;incomeExpanded=true;ScrollView scroll=new ScrollView(activity);LinearLayout panel=activity.vertical();scroll.addView(panel);dailyCard(panel);new MaterialAlertDialogBuilder(activity).setTitle("Ingresos y estadísticas").setView(scroll).setPositiveButton("Cerrar",null).show();
    }
    private void dailyCard(LinearLayout parent){
        JSONObject day=snapshot.optJSONObject("daily");if(day==null)return;LinearLayout c=card(parent);long total=day.optLong("total");label(c,"Ingresos del día");c.addView(activity.text(cop(total),35,activity.INK,true));
        incomeBar(c,"Método de pago",total,new String[]{"Efectivo","Transferencia"},new long[]{day.optLong("cash"),day.optLong("transfer")},new int[]{0xffc9baf5,0xffa8ddc0});
        incomeBar(c,"Origen del ingreso",total,new String[]{"Servicios","Productos"},new long[]{day.optLong("services"),day.optLong("products")},new int[]{0xfffbed98,0xff94bfff});
    }
    private void incomeBar(LinearLayout c,String title,long total,String[] names,long[] values,int[] colors){
        label(c,title);LinearLayout bar=new LinearLayout(activity);bar.setBackground(activity.bg(0xff292833,6));c.addView(bar,new LinearLayout.LayoutParams(-1,activity.dp(12)));
        for(int i=0;i<values.length;i++){if(values[i]>0&&total>0){View segment=new View(activity);segment.setBackground(activity.bg(colors[i],4));LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,-1,(float)values[i]/total);lp.rightMargin=activity.dp(2);bar.addView(segment,lp);}}
        if(!incomeExpanded){LinearLayout legend=new LinearLayout(activity);for(int i=0;i<names.length;i++){TextView item=activity.text("● "+names[i],12,colors[i],true);legend.addView(item,new LinearLayout.LayoutParams(0,-2,1));}c.addView(legend);return;}
        for(int i=0;i<values.length;i++){LinearLayout row=new LinearLayout(activity);row.setGravity(android.view.Gravity.CENTER_VERTICAL);TextView name=activity.text("●  "+names[i],13,colors[i],true);row.addView(name,new LinearLayout.LayoutParams(0,-2,1));row.addView(activity.text(cop(values[i])+" · "+String.format(Locale.US,"%.1f%%",total>0?100.0*values[i]/total:0),13,activity.INK,false));c.addView(row);}
    }
    private LinearLayout card(LinearLayout parent){return PetUI.card(activity,parent);}
    private long total(){long n=selectedService==null?0:selectedService.optLong("price");JSONArray products=rows(snapshot,"products");for(int i=0;i<products.length();i++){JSONObject p=products.optJSONObject(i);if(p!=null)n+=p.optLong("price")*quantity(p.optString("id"));}return n;}
    private void renderCash(){
        saleHero();JSONObject sh=snapshot.optJSONObject("current");        if(pendingSale!=null){LinearLayout recovery=card(results);label(recovery,"Venta pendiente de confirmar. Reintenta la solicitud original para evitar duplicados.");button(recovery,"Reintentar venta original",this::submitPending);renderShift(sh);return;}
        label(results,"Servicios pendientes de cobro ("+snapshot.optInt("dueCount")+")");
        if(selectedService!=null)button(results,"Quitar "+selectedService.optString("pet")+" del carrito",()->{selectedService=null;deliveryPhoto="";render();});
        JSONArray due=rows(snapshot,"due");for(int i=0;i<due.length();i++){JSONObject a=due.optJSONObject(i);if(a==null)continue;LinearLayout c=card(results);label(c,a.optString("pet")+" · "+a.optString("service")+" · "+cop(a.optLong("price")));button(c,selectedService!=null&&selectedService.optString("id").equals(a.optString("id"))?"Servicio seleccionado":"Agregar servicio",()->{selectedService=a;deliveryPhoto="";render();});}
        if(selectedService!=null){LinearLayout c=card(results);label(c,"Entrega · "+selectedService.optString("pet"));deliveryLabel=activity.text(deliveryPhoto.isEmpty()?"Foto final requerida":"Foto final capturada",14,activity.MUTED,false);c.addView(deliveryLabel);button(c,"Tomar foto final",this::takeDelivery);}
        if(selectedService==null){JSONArray paid=rows(snapshot,"paidDue");for(int i=0;i<paid.length();i++){JSONObject a=paid.optJSONObject(i);if(a!=null)button(results,"Finalizar entrega pagada · "+a.optString("pet"),()->finishPaid(a));}}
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
        if(sh!=null&&(total()>0||selectedService!=null))button(results,"Registrar venta · "+cop(total()),()->pay(sh));
        renderShift(sh);
    }
    private void renderShift(JSONObject sh){
        LinearLayout shiftCard=card(results);
        PetUI.fold(activity,shiftCard,sh==null?"Caja cerrada":"Caja abierta",sh!=null&&!shiftExpanded?"Ventas del turno · "+cop(sh.optLong("total")):"",shiftExpanded,()->{shiftExpanded=!shiftExpanded;render();});
        if(sh==null)button(shiftCard,"Abrir caja",()->cashDialog(null));
        else if(shiftExpanded){label(shiftCard,"Base "+cop(sh.optLong("opening"))+" · Efectivo "+cop(sh.optLong("cash"))+"\nTransferencias "+cop(sh.optLong("transfer"))+" · Esperado "+cop(sh.optLong("expectedCash")));if(pendingSale==null)button(shiftCard,"Cerrar caja",()->cashDialog(sh));}
        if(sh!=null){LinearLayout fold=card(results);PetUI.fold(activity,fold,"Movimientos del turno",sh.optInt("count")+" ventas",movementsExpanded,()->{movementsExpanded=!movementsExpanded;render();});JSONArray sales=movementsExpanded?rows(sh,"sales"):new JSONArray();for(int i=0;i<sales.length();i++){JSONObject x=sales.optJSONObject(i);if(x==null)continue;LinearLayout c=card(results);label(c,x.optString("service")+" · "+x.optString("pet")+" · "+cop(x.optLong("total"))+"\n"+x.optString("method")+" · Efectivo "+cop(x.optLong("cash"))+" · Transferencia "+cop(x.optLong("transfer")));if(!x.optString("proofDigest","").isEmpty()&&!x.isNull("proofDigest"))button(c,"Ver comprobante",()->showProof(x.optString("id")));JSONArray items=rows(x,"items");for(int k=0;k<items.length();k++){JSONObject item=items.optJSONObject(k);if(item!=null)label(c,item.optInt("quantity")+" × "+item.optString("name"));}}}
        label(results,"Últimos cierres");JSONArray shifts=rows(snapshot,"shifts");for(int i=0;i<shifts.length();i++){JSONObject x=shifts.optJSONObject(i);if(x!=null&&x.has("closed"))label(card(results),date(x.optLong("closed"))+" · Ventas "+cop(x.optLong("total"))+" · Diferencia "+cop(x.optLong("difference")));}
    }
    private void saleHero(){
        LinearLayout hero=card(results);hero.addView(activity.text("Total de la venta",15,activity.MUTED,true));hero.addView(activity.text(cop(total()),38,activity.INK,true));hero.addView(activity.text(unitCount()+" productos"+(selectedService==null?"":" · 1 servicio"),13,activity.MUTED,false));
        LinearLayout methods=new LinearLayout(activity);LinearLayout.LayoutParams methodsLp=new LinearLayout.LayoutParams(-1,-2);methodsLp.topMargin=activity.dp(12);hero.addView(methods,methodsLp);
        String[] ids={"cash","transfer","mixed"},names={"Efectivo","Transferencia","Mixto"};
        for(int i=0;i<3;i++){String value=ids[i];boolean selected=method.equals(value);LinearLayout tile=activity.vertical();tile.setGravity(android.view.Gravity.CENTER);tile.setBackground(activity.bg(selected?PetUI.ACCENT:PetUI.BG,14));LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,activity.dp(76),1);if(i>0)lp.leftMargin=activity.dp(6);methods.addView(tile,lp);tile.addView(PetUI.image(activity,value,selected?activity.DARK:PetUI.MUTED),new LinearLayout.LayoutParams(activity.dp(26),activity.dp(26)));TextView t=activity.text(names[i],11,selected?activity.DARK:PetUI.MUTED,true);t.setSingleLine();t.setGravity(android.view.Gravity.CENTER);tile.addView(t);tile.setContentDescription(names[i]+(selected?", seleccionado":""));tile.setEnabled(pendingSale==null);tile.setOnClickListener(v->{if(pendingSale==null){method=value;render();}});}
    }
    private void catalogDialog(){
        JSONArray products=rows(snapshot,"products");ArrayList<JSONObject> list=new ArrayList<>();ArrayList<String> names=new ArrayList<>();names.add("+ Añadir producto");for(int i=0;i<products.length();i++){JSONObject p=products.optJSONObject(i);if(p!=null){list.add(p);names.add(p.optString("name")+" · "+cop(p.optLong("price"))+" · Stock "+p.optInt("stock"));}}
        new MaterialAlertDialogBuilder(activity).setTitle("Productos").setItems(names.toArray(new String[0]),(d,i)->productEditor(i==0?null:list.get(i-1))).show();
    }
    private void productEditor(JSONObject p){EditText name=field("Nombre",str(p,"name"),false),price=field("Precio COP",str(p,"price"),true),stock=field("Stock",p==null?"0":str(p,"stock"),true);LinearLayout l=fields(name,price,stock);CheckBox active=new CheckBox(activity);active.setText("Disponible para venta");active.setChecked(p==null||p.optBoolean("active",true));l.addView(active);
        form("Producto",l,()->{JSONObject data=activity.obj("action","saveProduct","name",val(name),"price",number(price),"stock",number(stock),"active",active.isChecked());if(p!=null)try{data.put("productId",p.optString("id"));data.put("revision",p.optInt("revision"));}catch(JSONException e){throw new IllegalArgumentException(e);}mutate(data);});}
    private void pay(JSONObject shift){
        if(selectedService!=null&&(deliveryPhoto.isEmpty()||processingProof||snapshot.optJSONObject("capabilities")==null||!snapshot.optJSONObject("capabilities").optBoolean("deliveryPhoto"))){Toast.makeText(activity,"Actualiza el servidor y toma la foto final antes de cobrar",Toast.LENGTH_LONG).show();return;}
        if(!method.equals("cash")&&(snapshot.optJSONObject("capabilities")==null||!snapshot.optJSONObject("capabilities").optBoolean("paymentProof"))){Toast.makeText(activity,"Actualiza el servidor PET para guardar comprobantes",Toast.LENGTH_LONG).show();return;}proof="";proofLabel=null;long total=total();EditText tender=field("Efectivo recibido COP",method.equals("cash")?String.valueOf(total):"",true),transfer=field("Transferencia COP","",true);LinearLayout l=activity.vertical();l.setPadding(activity.dp(18),0,activity.dp(18),0);label(l,"Total "+cop(total));if(method.equals("mixed"))l.addView(transfer);if(!method.equals("transfer"))l.addView(tender);CheckBox verified=new CheckBox(activity);verified.setText("Confirmé el ingreso en la cuenta bancaria");if(!method.equals("cash")){proofLabel=activity.text("Sin comprobante",14,activity.MUTED,false);l.addView(proofLabel);button(l,"Tomar foto del comprobante",this::takeBankProof);l.addView(verified);}
        TextView change=activity.text("",15,activity.INK,true);l.addView(change);android.text.TextWatcher watch=new android.text.TextWatcher(){public void beforeTextChanged(CharSequence s,int a,int c,int f){}public void onTextChanged(CharSequence s,int a,int b,int c){try{long t=method.equals("transfer")?total:method.equals("mixed")?number(transfer):0;long due=total-t;change.setText("Efectivo requerido "+cop(due)+" · Cambio "+cop(Math.max(0,number(tender)-due)));}catch(Exception ignored){}}public void afterTextChanged(android.text.Editable e){}};tender.addTextChangedListener(watch);transfer.addTextChangedListener(watch);
        androidx.appcompat.app.AlertDialog dialog=new MaterialAlertDialogBuilder(activity).setTitle("Confirmar "+methodLabel()).setView(l).setNegativeButton("Cancelar",null).setPositiveButton("Registrar",null).create();dialog.show();dialog.getButton(-1).setOnClickListener(v->{try{long t=method.equals("transfer")?total:method.equals("mixed")?number(transfer):0;long c=total-t;if(c<0||t<0||(method.equals("mixed")&&(t==0||c==0))||(!method.equals("transfer")&&number(tender)<c)||(t>0&&(!verified.isChecked()||proof.isEmpty()||processingProof)))throw new IllegalArgumentException();JSONArray items=new JSONArray();JSONArray products=rows(snapshot,"products");for(int i=0;i<products.length();i++){JSONObject p=products.optJSONObject(i);if(p==null)continue;int q=quantity(p.optString("id"));if(q>0)items.put(activity.obj("id",p.optString("id"),"quantity",q,"price",p.optLong("price")));}pendingSale=activity.obj("action",selectedService==null?"productSale":"checkout","id",selectedService==null?"":selectedService.optString("id"),"requestId",saleRequest,"shiftId",shift.optString("id"),"items",items,"cash",c,"transfer",t,"transferConfirmed",t==0||verified.isChecked(),"proofRequired",true,"proof",t>0?proof:"","deliver",selectedService!=null,"deliveryPhoto",selectedService!=null?deliveryPhoto:"");if(!persistPending()){pendingSale=null;throw new IllegalStateException("No se pudo guardar la recuperación de venta");}dialog.dismiss();render();submitPending();}catch(Exception e){Toast.makeText(activity,"Revisa importes y verificación bancaria",Toast.LENGTH_LONG).show();}});
    }
    private String methodLabel(){return method.equals("cash")?"efectivo":method.equals("transfer")?"transferencia":"pago mixto";}
    private void submitPending(){if(pendingSale==null)return;call("pet-agenda",pendingSale,v->{if(v!=null){clearPending();pendingSale=null;selectedService=null;cart.clear();proof="";deliveryPhoto="";method="cash";saleRequest=UUID.randomUUID().toString();Toast.makeText(activity,v.optString("message"),Toast.LENGTH_LONG).show();load();}});}
    private void form(String title,LinearLayout fields,Runnable save){
        new MaterialAlertDialogBuilder(activity).setTitle(title).setView(fields).setNegativeButton("Cancelar",null).setPositiveButton("Guardar",(d,w)->{try{save.run();}catch(Exception e){Toast.makeText(activity,"Revisa los datos",Toast.LENGTH_LONG).show();}}).show();
    }
    private LinearLayout fields(EditText... values){LinearLayout l=activity.vertical();l.setPadding(activity.dp(18),0,activity.dp(18),0);for(EditText e:values)l.addView(e);return l;}
    private String str(JSONObject o,String k){return o==null?"":o.optString(k,"");}
    private void owner(JSONObject o){
        EditText name=field("Nombre",str(o,"name"),false),phone=field("Teléfono",str(o,"phone"),false),notes=field("Notas",str(o,"notes"),false);
        form("Ficha del cliente",fields(name,phone,notes),()->{JSONObject p=activity.obj("action","saveOwner","name",val(name),"phone",val(phone),"notes",val(notes));if(o!=null)p=activity.obj("action","saveOwner","ownerUid",o.optString("uid"),"name",val(name),"phone",val(phone),"notes",val(notes));mutate(p);});
    }
    private Spinner sexPicker(LinearLayout form, JSONObject pet) {
        form.addView(activity.text("Sexo de la mascota",14,activity.MUTED,false));
        Spinner picker=new Spinner(activity);
        picker.setAdapter(new ArrayAdapter<>(activity,android.R.layout.simple_spinner_dropdown_item,new String[]{"Sin indicar","Macho","Hembra"}));
        picker.setSelection("M".equals(str(pet,"sex"))?1:"F".equals(str(pet,"sex"))?2:0);
        form.addView(picker);
        return picker;
    }
    private String sexValue(Spinner picker) {
        return new String[]{"unknown","M","F"}[picker.getSelectedItemPosition()];
    }
    private void pet(JSONObject o,JSONObject p){
        EditText name=field("Nombre mascota",str(p,"name"),false),breed=field("Raza",str(p,"breed"),false),size=field("Tamaño",str(p,"size"),false),notes=field("Notas / comportamiento",str(p,"notes"),false),allergies=field("Alergias",str(p,"allergies"),false),days=field("Frecuencia en días",p==null?"30":String.valueOf(p.optInt("intervalDays",30)),true);
        Spinner species=new Spinner(activity);species.setAdapter(new ArrayAdapter<String>(activity,android.R.layout.simple_spinner_dropdown_item,new String[]{"Sin indicar","Perro","Gato"}));species.setSelection("dog".equals(str(p,"species"))?1:"cat".equals(str(p,"species"))?2:0);LinearLayout petFields=fields(name,breed,size,notes,allergies,days);petFields.addView(species);Spinner sex=sexPicker(petFields,p);form("Ficha de mascota",petFields,()->{JSONObject payload=activity.obj("action","savePet","ownerUid",o.optString("uid"),"name",val(name),"breed",val(breed),"size",val(size),"species",new String[]{"unknown","dog","cat"}[species.getSelectedItemPosition()],"sex",sexValue(sex),"notes",val(notes),"allergies",val(allergies),"intervalDays",number(days));if(p!=null)try{payload.put("petUid",p.optString("uid"));}catch(JSONException e){throw new IllegalArgumentException(e);}mutate(payload);});
    }
    private void history(JSONObject p){call("pet-agenda",activity.obj("action","petHistory","petUid",p.optString("uid")),v->{if(v==null)return;JSONObject profile=v.optJSONObject("pet");StringBuilder s=new StringBuilder("Sexo: "+PetUI.sexLabel(str(profile,"sex"))+"\nÚltima visita: "+date(profile==null?0:profile.optLong("lastVisit"))+"\nPróxima sugerida: "+str(profile,"nextSuggested")+"\n\n");JSONArray a=rows(v,"history");for(int i=0;i<a.length();i++){JSONObject x=a.optJSONObject(i);if(x!=null)s.append(x.optString("date")+" · "+x.optString("service")+" · "+PetUI.sexLabel(x.optString("sex"))+" · "+cop(x.optLong("price"))+"\n"+(x.optJSONObject("payment")==null?"Sin cobro":"Pagado")+"\n\n");}new MaterialAlertDialogBuilder(activity).setTitle(p.optString("name")).setMessage(s.toString()).setPositiveButton("Cerrar",null).show();});}
    private void service(JSONObject p){
        JSONArray options=rows(snapshot,"services");ArrayList<String> names=new ArrayList<>();for(int i=0;i<options.length();i++){JSONObject x=options.optJSONObject(i);if(x!=null)names.add(x.optString("name"));}
        if(names.isEmpty())return;
        new MaterialAlertDialogBuilder(activity).setTitle("Servicio ya realizado").setItems(names.toArray(new String[0]),(d,i)->{EditText price=field("Precio COP","",true),notes=field("Observaciones","",false);String id=UUID.randomUUID().toString();LinearLayout inputs=fields(price,notes);Spinner sex=sexPicker(inputs,p);form(names.get(i),inputs,()->mutate(activity.obj("action","recordService","requestId",id,"sex",sexValue(sex),"petUid",p.optString("uid"),"service",names.get(i),"price",number(price),"observations",val(notes))));}).show();
    }
    private void finishPaid(JSONObject a){
        deliveryPhoto="";LinearLayout l=activity.vertical();deliveryLabel=activity.text("Foto final requerida",14,activity.MUTED,false);l.addView(deliveryLabel);button(l,"Tomar foto final",this::takeDelivery);
        androidx.appcompat.app.AlertDialog dialog=new MaterialAlertDialogBuilder(activity).setTitle("Entregar "+a.optString("pet")+" · ya pagada").setView(l).setNegativeButton("Cancelar",null).setPositiveButton("Confirmar",null).create();dialog.show();dialog.getButton(-1).setOnClickListener(v->{if(deliveryPhoto.isEmpty()||processingProof){Toast.makeText(activity,"Toma la foto final",Toast.LENGTH_SHORT).show();return;}dialog.dismiss();mutate(activity.obj("action","finishDelivery","id",a.optString("id"),"deliveryPhoto",deliveryPhoto));deliveryPhoto="";});
    }
    private void walkIn(JSONObject p){
        JSONArray opts=rows(snapshot,"services");ArrayList<String> names=new ArrayList<>();for(int i=0;i<opts.length();i++){JSONObject x=opts.optJSONObject(i);if(x!=null)names.add(x.optString("name"));}if(names.isEmpty())return;
        new MaterialAlertDialogBuilder(activity).setTitle("Atención inmediata · "+p.optString("name")).setItems(names.toArray(new String[0]),(d,i)->{EditText price=field("Precio acordado COP","",true),notes=field("Observaciones","",false);String req=UUID.randomUUID().toString();LinearLayout inputs=fields(price,notes);Spinner sex=sexPicker(inputs,p);form("Iniciar servicio ahora",inputs,()->{if(val(price).isEmpty())throw new IllegalArgumentException();mutate(activity.obj("action","walkIn","requestId",req,"sex",sexValue(sex),"petUid",p.optString("uid"),"service",names.get(i),"price",number(price),"observations",val(notes)));});}).show();
    }
    private void manualAppointment(JSONObject p){
        JSONArray opts=rows(snapshot,"services");ArrayList<String> names=new ArrayList<>();for(int i=0;i<opts.length();i++){JSONObject x=opts.optJSONObject(i);if(x!=null)names.add(x.optString("name"));}if(names.isEmpty())return;
        new MaterialAlertDialogBuilder(activity).setTitle("Servicio para "+p.optString("name")).setItems(names.toArray(new String[0]),(d,i)->{
            Calendar cal=Calendar.getInstance(TimeZone.getTimeZone("America/Bogota"));android.app.DatePickerDialog picker=new android.app.DatePickerDialog(activity,(v,y,m,dd)->{
                String date=String.format(Locale.US,"%04d-%02d-%02d",y,m+1,dd);
                call("pet-agenda",activity.obj("action","manualSlots","service",names.get(i),"date",date),r->{if(r==null)return;JSONArray slots=rows(r,"slots");String[] hours=new String[slots.length()];for(int k=0;k<hours.length;k++)hours[k]=slots.optString(k);if(hours.length==0){Toast.makeText(activity,"Sin cupos para esa fecha",Toast.LENGTH_LONG).show();return;}
                    new MaterialAlertDialogBuilder(activity).setTitle("Cupos disponibles").setItems(hours,(dlg,h)->{EditText price=field("Precio acordado COP","",true),notes=field("Observaciones","",false);String req=UUID.randomUUID().toString();LinearLayout inputs=fields(price,notes);Spinner sex=sexPicker(inputs,p);form(date+" · "+hours[h],inputs,()->{if(val(price).isEmpty())throw new IllegalArgumentException();mutate(activity.obj("action","manualAppointment","requestId",req,"sex",sexValue(sex),"petUid",p.optString("uid"),"service",names.get(i),"date",date,"hour",hours[h],"price",number(price),"observations",val(notes)));});}).show();
                });
            },cal.get(Calendar.YEAR),cal.get(Calendar.MONTH),cal.get(Calendar.DAY_OF_MONTH));picker.show();
        }).show();
    }
    private void cashDialog(JSONObject sh){EditText n=field(sh==null?"Base inicial COP":"Efectivo contado COP",sh==null?"0":"",true);form(sh==null?"Abrir caja":"Cerrar caja",fields(n),()->mutate(sh==null?activity.obj("action","openCash","opening",number(n)):activity.obj("action","closeCash","shiftId",sh.optString("id"),"counted",number(n))));}
    private void checkout(JSONObject a){
        EditText c=field("Efectivo COP",String.valueOf(a.optLong("price")),true),t=field("Transferencia COP","0",true);LinearLayout l=fields(c,t);CheckBox confirmed=new CheckBox(activity);confirmed.setText("Verifiqué la transferencia si aplica");l.addView(confirmed);
        form("Cobrar "+cop(a.optLong("price")),l,()->mutate(activity.obj("action","checkout","id",a.optString("id"),"cash",number(c),"transfer",number(t),"transferConfirmed",confirmed.isChecked())));
    }
}
