package com.tars.pos;

import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.text.InputType;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.widget.*;
import androidx.appcompat.app.AlertDialog;
import com.google.android.material.bottomsheet.BottomSheetDialog;
import com.google.android.material.button.MaterialButton;
import com.google.android.material.dialog.MaterialAlertDialogBuilder;
import com.google.android.material.textfield.TextInputEditText;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;

/** Authenticated native Lab 05 flow. The existing sale and proof actions remain the source of truth. */
final class PaymentAccountsView {
    static final int PICK=6105;
    private static final int MAX_IMAGE=1024*1024;
    private static final int[] LOGOS={R.drawable.pay_nu,R.drawable.pay_nequi,R.drawable.pay_daviplata,R.drawable.pay_bancolombia};
    private final MainActivity a;
    private BottomSheetDialog dialog;
    private LinearLayout panel;
    private ScrollView scroll;
    private MainActivity.ApiSession session;
    private String selectedId="",selectedName="",selectedDraft="";
    private long selectedEpoch=-1,selectedRevision=-1;
    private Edit edit;
    private int generation=0;
    private static final class Edit {
        final String id;final long revision;final LinearLayout body;
        final EditText holder,account,label;final Spinner kind;final ImageView preview;
        final MaterialButton save,choose; final TextView status;
        String image=null; boolean hasImage,working;
        Edit(String id,long revision,LinearLayout body,EditText holder,EditText account,EditText label,Spinner kind,ImageView preview,MaterialButton save,MaterialButton choose,TextView status,boolean hasImage){
            this.id=id;this.revision=revision;this.body=body;this.holder=holder;this.account=account;this.label=label;this.kind=kind;this.preview=preview;this.save=save;this.choose=choose;this.status=status;this.hasImage=hasImage;
        }
    }
    PaymentAccountsView(MainActivity a){this.a=a;}
    String selectedLabel(){return a.transfer&&selectedEpoch==a.apiSession().epoch&&selectedDraft.equals(a.draftId)?selectedName:"";}
    void clearSelection(){selectedId="";selectedName="";selectedDraft="";selectedEpoch=-1;selectedRevision=-1;}
    private boolean alive(int g,MainActivity.ApiSession s){return generation==g&&dialog!=null&&dialog.isShowing()&&a.current(s);}
    private int dp(int n){return a.dp(n);}
    private void open(String title){
        if(dialog!=null)dialog.dismiss();
        session=a.apiSession(); generation++; edit=null;
        dialog=new BottomSheetDialog(a);scroll=new ScrollView(a);panel=a.vertical();panel.setPadding(dp(16),dp(12),dp(16),dp(16));
        scroll.addView(panel);dialog.setContentView(scroll);
        BottomSheetDialog thisDialog=dialog;
        dialog.setOnDismissListener(d->{if(dialog==thisDialog){generation++;edit=null;dialog=null;panel=null;scroll=null;}});
        dialog.show();dialog.getBehavior().setState(com.google.android.material.bottomsheet.BottomSheetBehavior.STATE_EXPANDED);header(title);
    }
    private void header(String title){
        panel.removeAllViews();edit=null;
        LinearLayout row=new LinearLayout(a);row.setGravity(Gravity.CENTER_VERTICAL);
        TextView t=a.text(title,21,a.INK,true);row.addView(t,new LinearLayout.LayoutParams(0,-2,1));
        TextView x=a.text("×",26,a.INK,true);x.setGravity(Gravity.CENTER);x.setContentDescription("Cerrar");x.setBackground(a.bg(a.PANEL,20));row.addView(x,new LinearLayout.LayoutParams(dp(44),dp(44)));x.setOnClickListener(v->dialog.dismiss());
        panel.addView(row);scroll.scrollTo(0,0);
    }
    private void note(String txt,int color){panel.addView(a.text(txt,13,color,false));}
    private void spacing(LinearLayout l,int n){View v=new View(a);l.addView(v,new LinearLayout.LayoutParams(1,dp(n)));}
    private void button(String label,Runnable r){a.button(panel,label,r);}
    private void error(String message,Runnable retry){if(panel==null)return;header("Cuentas de cobro");note(message,a.MUTED);if(retry!=null)button("Reintentar",retry);button("Volver",()->dialog.dismiss());}
    private interface Result {void accept(JSONObject result);}
    private void request(JSONObject payload,String bank,Result success,Runnable retry){
        final int g=++generation;final MainActivity.ApiSession s=session;
        new Thread(()->{try{
            JSONObject result=a.request("payment-accounts",payload,s,bank==null?"":"&bank="+bank,null);
            a.runOnUiThread(()->{if(alive(g,s))success.accept(result);});
        }catch(Exception e){a.runOnUiThread(()->{if(alive(g,s))error("No se pudo consultar o guardar la cuenta. "+e.getMessage(),retry);});}}).start();
    }
    void showSelector(){if(!a.transfer||a.data==null)return;open("Elige dónde recibir el pago");loadSelector();}
    private void loadSelector(){header("Elige dónde recibir el pago");note("Consultando cuentas del servidor…",a.MUTED);request(null,null,this::selector,this::loadSelector);}
    private JSONObject accountIn(JSONArray list,String id){if(list!=null)for(int i=0;i<list.length();i++){JSONObject item=list.optJSONObject(i);if(item!=null&&id.equals(item.optString("bank")))return item;}return new JSONObject();}
    private long amount(){return PaymentAccountStyle.amount(a.cartTotal,a.mixed,a.transferValue());}
    private String amountText(){long value=amount();return value<0?"Por definir":a.money(value);}
    private GradientDrawable surface(int color,int stroke,int radius){GradientDrawable d=a.bg(color,radius);d.setStroke(dp(1),stroke);return d;}
    private TextView centered(String text,int size,int color,boolean bold){TextView v=a.text(text,size,color,bold);v.setGravity(Gravity.CENTER);return v;}
    private ImageView logo(int id){ImageView image=new ImageView(a);image.setImageResource(id);image.setScaleType(ImageView.ScaleType.FIT_CENTER);image.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);return image;}
    private void selector(JSONObject list){
        header("Elige dónde recibir el pago");LinearLayout amountBar=amountBar(null);panel.addView(amountBar);spacing(panel,10);
        JSONArray rows=list.optJSONArray("accounts");
        boolean configured=false;
        for(int row=0;row<2;row++){
            LinearLayout line=new LinearLayout(a);
            for(int col=0;col<2;col++){
                final int index=row*2+col;final String id=PaymentAccountStyle.IDS[index];JSONObject entry=accountIn(rows,id);boolean enabled=entry.optBoolean("configured");configured|=enabled;
                PaymentAccountStyle style=PaymentAccountStyle.of(id);
                LinearLayout tile=a.vertical();tile.setGravity(Gravity.CENTER);tile.setPadding(dp(8),dp(8),dp(8),dp(8));tile.setBackground(surface(style.paper,style.accent,16));tile.setMinimumHeight(dp(88));
                LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,-2,1);if(col==0)lp.rightMargin=dp(8);line.addView(tile,lp);
                ImageView im=logo(LOGOS[index]);tile.addView(im,new LinearLayout.LayoutParams(index==3?-1:dp(index==1?40:76),dp(index==2?46:35)));
                if(index==1)tile.addView(centered("Nequi",12,style.ink,true));if(!enabled)tile.addView(centered("Sin configurar",11,style.ink,false));
                tile.setContentDescription(PaymentAccountStyle.NAMES[index]+(enabled?"":" · Sin configurar"));tile.setEnabled(enabled);tile.setAlpha(enabled?1f:.48f);tile.setFocusable(enabled);
                if(enabled)tile.setOnClickListener(v->loadCard(id));
            }
            panel.addView(line);spacing(panel,8);
        }
        JSONObject other=accountIn(rows,"other");boolean enabled=other.optBoolean("configured");configured|=enabled;
        MaterialButton extra=a.control("＋  Otra entidad"+(enabled?" · "+other.optString("label"):" · Sin configurar"),()->loadCard("other"));extra.setEnabled(enabled);panel.addView(extra,new LinearLayout.LayoutParams(-1,dp(52)));
        if(!configured){note("Configura los QR desde Ajustes → Cuentas de cobro QR, en modo real. Puedes continuar con el comprobante habitual.",a.MUTED);}
        button("Volver a caja",()->dialog.dismiss());
    }
    private LinearLayout amountBar(PaymentAccountStyle style){
        LinearLayout row=new LinearLayout(a);row.setGravity(Gravity.CENTER_VERTICAL);row.setPadding(dp(14),dp(15),dp(14),dp(15));row.setMinimumHeight(dp(82));
        int labelColor=a.MUTED,valueColor=a.PALE;
        if(style==null)row.setBackground(surface(0xff282431,0xff494251,18));
        else{GradientDrawable gradient=new GradientDrawable(GradientDrawable.Orientation.TL_BR,style.gradient);gradient.setCornerRadius(dp(20));gradient.setStroke(dp(1),style.accent);row.setBackground(gradient);labelColor=style.label;valueColor=style.amountInk;}
        TextView label=a.text("Valor a transferir",14,labelColor,true);row.addView(label,new LinearLayout.LayoutParams(0,-2,1));
        TextView value=a.text(amountText(),30,valueColor,true);value.setTypeface(Typeface.create("sans-serif",Typeface.BOLD));value.setGravity(Gravity.END);value.setMaxLines(2);row.addView(value,new LinearLayout.LayoutParams(-2,-2));return row;
    }
    private void loadCard(String id){header("Cobrar por transferencia");note("Cargando QR…",a.MUTED);request(null,id,result->card(id,result),()->loadCard(id));}
    private void card(String id,JSONObject account){
        boolean demo=account.optBoolean("previewOnly"),configured=demo?account.optBoolean("configured"):!account.isNull("image")&&!account.optString("image").isEmpty();
        if(!configured){error("La cuenta fue desactivada. Selecciona otra.",this::loadSelector);return;}
        String label=id.equals("other")?account.optString("label","Otra entidad"):PaymentAccountStyle.NAMES[PaymentAccountStyle.index(id)];
        if(!(selectedEpoch==a.apiSession().epoch&&selectedDraft.equals(a.draftId)&&id.equals(selectedId)&&selectedRevision==account.optLong("revision")))a.photo="";
        selectedId=id;selectedName=label;selectedEpoch=a.apiSession().epoch;selectedDraft=a.draftId;selectedRevision=account.optLong("revision");a.render();
        header("Cobrar por transferencia");button("‹ Cambiar entidad",this::loadSelector);panel.addView(amountBar(PaymentAccountStyle.of(id)));spacing(panel,10);
        PaymentAccountStyle style=PaymentAccountStyle.of(id);LinearLayout poster=a.vertical();poster.setGravity(Gravity.CENTER);poster.setPadding(dp(16),dp(16),dp(16),dp(16));poster.setBackground(surface(style.paper,style.accent,20));panel.addView(poster);
        int i=PaymentAccountStyle.index(id);
        if(i<4){LinearLayout logos=new LinearLayout(a);logos.setGravity(Gravity.CENTER);
            logos.addView(logo(i==2?R.drawable.pay_breb_davi:R.drawable.pay_breb),new LinearLayout.LayoutParams(0,dp(36),1));
            View divider=new View(a);divider.setBackgroundColor(style.ink);divider.setAlpha(.25f);LinearLayout.LayoutParams div=new LinearLayout.LayoutParams(dp(1),dp(30));div.setMargins(dp(12),0,dp(12),0);logos.addView(divider,div);
            logos.addView(logo(LOGOS[i]),new LinearLayout.LayoutParams(0,dp(i==2?48:36),1));poster.addView(logos);
        }else poster.addView(centered(label,23,style.accent,true));
        spacing(poster,8);String holder=demo?"Comercio de prueba":account.optString("holder");
        String accountText=demo?"Datos ocultos en modo pruebas":account.optString("account");
        String kind="account".equals(account.optString("kind"))?"Número de cuenta":"Llave";
        if(i!=1)poster.addView(centered(i==0?"Paga aquí":i==2?"Escanea para pasar plata a:":i==3?"Paga con tu código QR":"Paga por transferencia",22,i==0?style.accent:style.ink,true));
        if(i==2)poster.addView(centered(holder,21,style.accent,true));
        spacing(poster,10);
        LinearLayout frame=a.vertical();frame.setGravity(Gravity.CENTER);frame.setPadding(dp(10),dp(10),dp(10),dp(10));frame.setBackground(surface(Color.WHITE,i==2||i==0?style.accent:0xffe8e3ed,12));poster.addView(frame,new LinearLayout.LayoutParams(-1,-2));
        if(demo)frame.addView(centered("MODO PRUEBA\nQR real oculto\nNo realizar pagos",18,0xff282724,true),new LinearLayout.LayoutParams(-1,dp(210)));
        else{
            Bitmap bitmap=decode(account.optString("image"));if(bitmap==null){error("La imagen QR no es válida. Revisa la cuenta en Ajustes.",this::loadSelector);return;}
            ImageView qr=new ImageView(a);qr.setImageBitmap(bitmap);qr.setScaleType(ImageView.ScaleType.FIT_CENTER);qr.setAdjustViewBounds(true);qr.setContentDescription("Código QR de "+label);frame.addView(qr,new LinearLayout.LayoutParams(-1,dp(260)));qr.setOnClickListener(v->enlarge(bitmap,label));
        }
        if(i==0){TextView strip=centered(kind+" asociada",13,Color.WHITE,true);strip.setBackground(a.bg(style.accent,8));strip.setPadding(dp(8),dp(8),dp(8),dp(8));poster.addView(strip,new LinearLayout.LayoutParams(-1,-2));}
        if(i!=2)poster.addView(centered(holder,19,style.ink,true));
        poster.addView(centered(kind,12,style.ink,false));TextView accountView=centered(accountText,18,style.keyInk,true);accountView.setTextIsSelectable(!demo);accountView.setPadding(dp(8),dp(9),dp(8),dp(9));accountView.setBackground(a.bg(style.keyBackground,10));poster.addView(accountView,new LinearLayout.LayoutParams(-1,-2));
        if(i==3){View stripe=new View(a);GradientDrawable d=new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,new int[]{0xffffdf38,0xfffa8044,0xff57c6dd});d.setCornerRadius(dp(4));stripe.setBackground(d);spacing(poster,10);poster.addView(stripe,new LinearLayout.LayoutParams(-1,dp(5)));}
        else if(i==2){View stripe=new View(a);stripe.setBackground(a.bg(style.accent,8));spacing(poster,10);poster.addView(stripe,new LinearLayout.LayoutParams(-1,dp(6)));}
        note(demo?"Modo pruebas: no se muestra el QR real ni la llave.":"Comprueba el titular, el monto y el ingreso del dinero en el banco. El QR no verifica el pago.",a.MUTED);
        button(amount()<0?"Definir monto en caja":"Continuar al comprobante",()->{boolean valid=amount()>=0;dialog.dismiss();if(valid&&a.transfer)a.takeSaleProof();});
    }
    private void enlarge(Bitmap bitmap,String label){ImageView im=new ImageView(a);im.setBackgroundColor(Color.WHITE);im.setPadding(dp(10),dp(10),dp(10),dp(10));im.setScaleType(ImageView.ScaleType.FIT_CENTER);im.setImageBitmap(bitmap);im.setAdjustViewBounds(true);new MaterialAlertDialogBuilder(a).setTitle(label+" · QR").setView(im).setPositiveButton("Cerrar",null).show();}
    void showSettings(){if(a.test){new MaterialAlertDialogBuilder(a).setTitle("Cuentas de cobro QR").setMessage("Cambia a modo real para configurar las cuentas de cobro del negocio.").setPositiveButton("Aceptar",null).show();return;}open("Cuentas de cobro QR");loadSettings();}
    private void loadSettings(){header("Cuentas de cobro QR");note("Consultando servidor…",a.MUTED);request(null,null,this::settings,this::loadSettings);}
    private void settings(JSONObject response){
        header("Cuentas de cobro QR");note("QR guardados en el servidor. Configura cada cuenta desde su aplicación bancaria.",a.MUTED);
        JSONArray rows=response.optJSONArray("accounts");
        for(int i=0;i<5;i++){final String id=PaymentAccountStyle.IDS[i];JSONObject entry=accountIn(rows,id);boolean active=entry.optBoolean("configured");LinearLayout row=new LinearLayout(a);row.setGravity(Gravity.CENTER_VERTICAL);row.setPadding(dp(12),dp(10),dp(12),dp(10));row.setBackground(surface(a.PANEL,0xff373341,16));
            PaymentAccountStyle style=PaymentAccountStyle.of(id);if(i<4){ImageView img=logo(LOGOS[i]);img.setPadding(dp(5),dp(5),dp(5),dp(5));img.setBackground(a.bg(style.paper,10));row.addView(img,new LinearLayout.LayoutParams(dp(58),dp(43)));}else row.addView(centered("+",24,a.PALE,true),new LinearLayout.LayoutParams(dp(58),dp(43)));
            LinearLayout col=a.vertical();col.setPadding(dp(10),0,0,0);col.addView(a.text(PaymentAccountStyle.NAMES[i],16,a.INK,true));col.addView(a.text(active?(i==4?entry.optString("label"):"QR guardado"):"Sin configurar",12,a.MUTED,false));row.addView(col,new LinearLayout.LayoutParams(0,-2,1));row.addView(a.text(active?"Editar":"Configurar",12,a.PALE,true));panel.addView(row);spacing(panel,8);row.setFocusable(true);row.setOnClickListener(v->loadEdit(id));
        }
        button("Cerrar",()->dialog.dismiss());
    }
    private void loadEdit(String id){header("Configurar cuenta");note("Cargando datos…",a.MUTED);request(null,id,res->edit(id,res),()->loadEdit(id));}
    private EditText input(String label,String value,int max){EditText v=new TextInputEditText(a);v.setSingleLine(true);v.setInputType(InputType.TYPE_CLASS_TEXT);v.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(max)});v.setText(value);panel.addView(a.field(label,v));spacing(panel,8);return v;}
    private void edit(String id,JSONObject account){
        header("Configurar "+PaymentAccountStyle.NAMES[PaymentAccountStyle.index(id)]);button("‹ Volver a cuentas",this::loadSettings);
        EditText label=id.equals("other")?input("Nombre de la entidad",account.optString("label"),60):null;
        EditText holder=input("Titular",account.optString("holder"),100);
        note("Tipo de dato",a.MUTED);Spinner kind=new Spinner(a);ArrayAdapter<String> adapter=new ArrayAdapter<>(a,android.R.layout.simple_spinner_dropdown_item,new String[]{"Llave","Número de cuenta"});kind.setAdapter(adapter);kind.setSelection("account".equals(account.optString("kind"))?1:0);panel.addView(kind,new LinearLayout.LayoutParams(-1,dp(48)));
        EditText value=input("Llave o número de cuenta",account.optString("account"),100);
        note("Imagen QR original (PNG/JPG, máximo 1 MiB). Selecciona solo el código con su margen blanco.",a.MUTED);
        ImageView preview=new ImageView(a);preview.setBackgroundColor(Color.WHITE);preview.setScaleType(ImageView.ScaleType.FIT_CENTER);preview.setAdjustViewBounds(true);preview.setPadding(dp(8),dp(8),dp(8),dp(8));panel.addView(preview,new LinearLayout.LayoutParams(-1,dp(160)));
        Bitmap existing=account.isNull("image")?null:decode(account.optString("image"));if(existing!=null)preview.setImageBitmap(existing);
        MaterialButton choose=a.control("Seleccionar imagen",this::pick);panel.addView(choose);TextView status=a.text(existing==null?"Sin imagen seleccionada":"QR guardado",13,a.MUTED,false);panel.addView(status);
        MaterialButton save=a.control("Guardar cuenta",this::save);panel.addView(save);boolean has=existing!=null;
        edit=new Edit(id,account.optLong("revision"),panel,holder,value,label,kind,preview,save,choose,status,has);
        if(has)button("Desactivar cuenta",()->{Edit expected=edit;new MaterialAlertDialogBuilder(a).setTitle("Desactivar cuenta").setMessage("Se retirará esta cuenta de cobro de todos los dispositivos.").setNegativeButton("Cancelar",null).setPositiveButton("Desactivar",(d,w)->{if(edit==expected&&expected!=null)savePayload(a.obj("bank",expected.id,"revision",expected.revision,"remove",true));}).show();});
    }
    private void pick(){if(edit==null||edit.working)return;try{a.startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*"),PICK);}catch(Exception ex){edit.status.setText("Selector de imágenes no disponible");}}
    void picked(Uri uri){
        final Edit e=edit;if(e==null||uri==null||e.working)return;final MainActivity.ApiSession s=session;final int g=generation;e.working=true;e.choose.setEnabled(false);e.save.setEnabled(false);e.status.setText("Leyendo imagen…");
        new Thread(()->{try(InputStream in=a.getContentResolver().openInputStream(uri)){
            if(in==null)throw new Exception("Imagen no disponible");
            ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] buf=new byte[8192];int n;while((n=in.read(buf))!=-1){if(out.size()+n>MAX_IMAGE)throw new Exception("La imagen supera 1 MiB");out.write(buf,0,n);}
            byte[] bytes=out.toByteArray();String encoded=Base64.encodeToString(bytes,Base64.NO_WRAP);Bitmap bitmap=decode(encoded);if(bitmap==null)throw new Exception("Usa PNG o JPG válido de hasta 4096 píxeles por lado");
            a.runOnUiThread(()->{if(alive(g,s)&&edit==e){e.working=false;e.image=encoded;e.hasImage=true;e.preview.setImageBitmap(bitmap);e.choose.setEnabled(true);e.save.setEnabled(true);e.status.setText("Imagen seleccionada. Revisa que el QR sea de tu cuenta.");}});
        }catch(Exception ex){a.runOnUiThread(()->{if(alive(g,s)&&edit==e){e.working=false;e.choose.setEnabled(true);e.save.setEnabled(true);e.status.setText(ex.getMessage());}});}}).start();
    }
    private static Bitmap decode(String encoded){try{
        if(encoded==null||encoded.isEmpty()||encoded.length()>1398104)return null;
        byte[] b=Base64.decode(encoded,Base64.DEFAULT);if(b.length>MAX_IMAGE)return null;BitmapFactory.Options o=new BitmapFactory.Options();o.inJustDecodeBounds=true;BitmapFactory.decodeByteArray(b,0,b.length,o);
        if(o.outWidth<=0||o.outHeight<=0||o.outWidth>4096||o.outHeight>4096||!("image/png".equals(o.outMimeType)||"image/jpeg".equals(o.outMimeType)))return null;
        o.inJustDecodeBounds=false;o.inSampleSize=Math.max(o.outWidth,o.outHeight)>2048?2:1;return BitmapFactory.decodeByteArray(b,0,b.length,o);
    }catch(Exception ex){return null;}}
    private void save(){Edit e=edit;if(e==null||e.working)return;String holder=e.holder.getText().toString().trim(),account=e.account.getText().toString().trim(),label=e.label==null?"":e.label.getText().toString().trim();
        if(holder.isEmpty()||account.isEmpty()||e.label!=null&&label.isEmpty()||!e.hasImage){e.status.setText("Completa los datos y selecciona el QR.");return;}
        JSONObject data=a.obj("bank",e.id,"revision",e.revision,"holder",holder,"kind",e.kind.getSelectedItemPosition()==1?"account":"key","account",account,"label",label);
        try{if(e.image!=null)data.put("image",e.image);}catch(Exception ex){e.status.setText("Imagen inválida");return;}
        new MaterialAlertDialogBuilder(a).setTitle("Guardar cuenta de cobro").setMessage("Confirma que el titular, el número o llave y el QR pertenecen a la misma cuenta de tu negocio.").setNegativeButton("Volver",null).setPositiveButton("Guardar",(d,w)->{if(edit==e)savePayload(data);}).show();
    }
    private void savePayload(JSONObject payload){header("Guardando cuenta");note("Espera la confirmación del servidor…",a.MUTED);request(payload,null,res->{Toast.makeText(a,"Cuenta actualizada",Toast.LENGTH_SHORT).show();clearSelection();loadSettings();},this::loadSettings);}
}
