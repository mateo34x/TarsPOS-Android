package com.tars.pos;

import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.LinearGradient;
import android.graphics.Shader;
import android.content.res.ColorStateList;
import android.view.Window;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.text.InputType;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.widget.*;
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
    // Lab 05 v1.4 design tokens, isolated from the global Android theme.
    private static final int SHEET=0xff1b1a22, SHEET_BORDER=0xff3d3949, INK=0xfff6f4f9,
        MUTED=0xffb4b0bd, ACCENT=0xffd4c5f4, DARK=0xff20172d, SECONDARY=0xff302c3f;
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
        dialog=new BottomSheetDialog(a);scroll=new ScrollView(a);panel=a.vertical();panel.setPadding(dp(15),dp(13),dp(15),dp(14));
        scroll.addView(panel);dialog.setContentView(scroll);
        BottomSheetDialog thisDialog=dialog;
        dialog.setOnDismissListener(d->{if(dialog==thisDialog){generation++;edit=null;dialog=null;panel=null;scroll=null;}});
        dialog.show();
        Window window=dialog.getWindow();
        if(window!=null){window.addFlags(android.view.WindowManager.LayoutParams.FLAG_DIM_BEHIND);window.setDimAmount(.60f);}
        View sheet=dialog.findViewById(com.google.android.material.R.id.design_bottom_sheet);
        if(sheet!=null){sheet.setBackgroundColor(Color.TRANSPARENT);GradientDrawable bg=surface(SHEET,SHEET_BORDER,0);bg.setCornerRadii(new float[]{dp(25),dp(25),dp(25),dp(25),0,0,0,0});scroll.setBackground(bg);scroll.setClipToOutline(true);}
        dialog.getBehavior().setState(com.google.android.material.bottomsheet.BottomSheetBehavior.STATE_EXPANDED);header(title);
    }
    private TextView label(String value,int size,int color,boolean bold){
        TextView t=new TextView(a);t.setText(value);t.setTextSize(size);t.setTextColor(color);
        t.setTypeface(bold?Typeface.create("sans-serif-medium",Typeface.NORMAL):a.regular);
        t.setIncludeFontPadding(false);return t;
    }
    private TextView strong(String value,int size,int color){TextView t=label(value,size,color,true);t.setTypeface(Typeface.create("sans-serif",Typeface.BOLD));return t;}
    private TextView center(String value,int size,int color,boolean bold){TextView t=label(value,size,color,bold);t.setGravity(Gravity.CENTER);return t;}
    private void header(String title){
        panel.removeAllViews();edit=null;
        View handle=new View(a);handle.setBackground(a.bg(0xff77717f,10));
        LinearLayout.LayoutParams hp=new LinearLayout.LayoutParams(dp(32),dp(4));hp.gravity=Gravity.CENTER_HORIZONTAL;hp.bottomMargin=dp(12);panel.addView(handle,hp);
        LinearLayout row=new LinearLayout(a);row.setGravity(Gravity.CENTER_VERTICAL);
        TextView t=label(title,21,INK,false);LinearLayout.LayoutParams tp=new LinearLayout.LayoutParams(0,-2,1);tp.rightMargin=dp(10);row.addView(t,tp);
        TextView x=center("×",22,0xffd9d3e0,false);x.setContentDescription("Cerrar");x.setBackground(a.bg(0xff302e39,30));row.addView(x,new LinearLayout.LayoutParams(dp(35),dp(35)));x.setOnClickListener(v->dialog.dismiss());
        panel.addView(row);spacing(panel,12);scroll.scrollTo(0,0);
    }
    private void note(String txt,int color){TextView v=label(txt,12,color,false);v.setGravity(Gravity.CENTER);v.setPadding(0,dp(8),0,dp(8));panel.addView(v);}
    private void spacing(LinearLayout l,int n){View v=new View(a);l.addView(v,new LinearLayout.LayoutParams(1,dp(n)));}
    private MaterialButton styledButton(String title,boolean primary,Runnable action){
        MaterialButton v=a.control(title,action);v.setTypeface(primary?Typeface.create("sans-serif-medium",Typeface.NORMAL):a.regular);v.setTextSize(14);v.setTextColor(primary?DARK:ACCENT);
        v.setBackgroundTintList(ColorStateList.valueOf(primary?ACCENT:SECONDARY));v.setCornerRadius(dp(15));v.setMinHeight(dp(46));v.setMinimumHeight(dp(46));v.setInsetTop(0);v.setInsetBottom(0);v.setPadding(dp(14),dp(10),dp(14),dp(10));return v;
    }
    private void addButton(LinearLayout parent,String title,boolean primary,Runnable action){
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.topMargin=dp(8);parent.addView(styledButton(title,primary,action),lp);
    }
    private void button(String title,Runnable action){addButton(panel,title,false,action);}
    private void back(String title,Runnable action){TextView v=label(title,13,ACCENT,false);v.setGravity(Gravity.CENTER_VERTICAL);v.setMinHeight(dp(36));v.setOnClickListener(w->action.run());panel.addView(v,new LinearLayout.LayoutParams(-1,-2));}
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
    private ImageView logo(int id){ImageView image=new ImageView(a);image.setImageResource(id);image.setScaleType(ImageView.ScaleType.FIT_CENTER);image.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);return image;}
    private void selector(JSONObject list){
        header("Elige dónde recibir el pago");panel.addView(amountBar(null));spacing(panel,11);
        JSONArray rows=list.optJSONArray("accounts");
        boolean configured=false;
        for(int row=0;row<2;row++){
            LinearLayout line=new LinearLayout(a);
            for(int col=0;col<2;col++){
                final int index=row*2+col;final String id=PaymentAccountStyle.IDS[index];JSONObject entry=accountIn(rows,id);boolean enabled=entry.optBoolean("configured");configured|=enabled;
                LinearLayout tile=a.vertical();tile.setGravity(Gravity.CENTER);tile.setMinimumHeight(dp(83));tile.setPadding(dp(8),dp(7),dp(8),dp(7));tile.setBackground(surface(PaymentAccountStyle.selectorPaper(index),PaymentAccountStyle.selectorBorder(index),16));
                LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,-2,1);if(col==0)lp.rightMargin=dp(9);line.addView(tile,lp);
                ImageView im=logo(LOGOS[index]);tile.addView(im,new LinearLayout.LayoutParams(dp(index==3?Math.min(137,Math.max(72,(a.getResources().getConfiguration().screenWidthDp-71)/2)):index==1?38:index==2?58:80),dp(index==3?35:index==1?31:index==2?46:39)));
                if(index==1){spacing(tile,2);tile.addView(center("Nequi",12,0xff321033,true));}
                if(!enabled){TextView status=center("Sin configurar",10,PaymentAccountStyle.selectorInk(index),false);status.setAlpha(.72f);tile.addView(status);}
                tile.setContentDescription(PaymentAccountStyle.NAMES[index]+(enabled?"":" · Sin configurar"));tile.setEnabled(enabled);tile.setFocusable(enabled);
                if(enabled)tile.setOnClickListener(v->loadCard(id));
            }
            panel.addView(line);spacing(panel,row==0?9:10);
        }
        JSONObject other=accountIn(rows,"other");boolean enabled=other.optBoolean("configured");configured|=enabled;
        LinearLayout extra=new LinearLayout(a);extra.setGravity(Gravity.CENTER_VERTICAL);extra.setPadding(dp(12),dp(9),dp(12),dp(9));extra.setBackground(surface(0xff2c283a,0xff4b435b,15));extra.setMinimumHeight(dp(54));
        TextView plus=center("+",23,0xff292139,true);plus.setBackground(a.bg(ACCENT,11));extra.addView(plus,new LinearLayout.LayoutParams(dp(35),dp(35)));
        LinearLayout words=a.vertical();LinearLayout.LayoutParams wp=new LinearLayout.LayoutParams(0,-2,1);wp.leftMargin=dp(11);wp.rightMargin=dp(8);extra.addView(words,wp);
        words.addView(strong("Otra entidad",14,0xfff5eeff));spacing(words,2);words.addView(label(enabled?other.optString("label"):"Sin configurar",11,0xffc4b9d6,false));
        extra.addView(center("›",22,MUTED,false));extra.setEnabled(enabled);extra.setFocusable(enabled);extra.setContentDescription("Otra entidad"+(enabled?"":" · Sin configurar"));if(enabled)extra.setOnClickListener(v->loadCard("other"));
        panel.addView(extra,new LinearLayout.LayoutParams(-1,-2));spacing(panel,3);
        if(!configured){note("Configura los QR desde Ajustes → Cuentas de cobro QR, en modo real. Puedes continuar con el comprobante habitual.",MUTED);}
        button("Volver a caja",()->dialog.dismiss());
    }
    private LinearLayout amountBar(PaymentAccountStyle style){
        LinearLayout row=new LinearLayout(a);row.setGravity(Gravity.CENTER_VERTICAL);
        boolean selector=style==null;row.setPadding(dp(selector?13:15),dp(selector?11:18),dp(selector?13:15),dp(selector?11:18));
        int labelColor=selector?0xffd6cce5:style.label,valueColor=selector?0xffeee5ff:style.amountInk;
        if(selector)row.setBackground(surface(0xff282431,0xff494251,14));
        else{GradientDrawable gradient=new GradientDrawable(GradientDrawable.Orientation.TL_BR,style.gradient);gradient.setCornerRadius(dp(20));gradient.setStroke(dp(1),style.amountBorder);row.setBackground(gradient);row.setMinimumHeight(dp(88));}
        TextView text=label(selector?"Monto a transferir":"Valor a transferir",selector?12:14,labelColor,!selector);if(!selector)text.setMaxWidth(dp(110));
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,-2,1);lp.rightMargin=dp(10);row.addView(text,lp);
        int width=a.getResources().getConfiguration().screenWidthDp;
        TextView value=strong(amountText(),selector?23:Math.max(26,Math.min(36,Math.round(width*.08f))),valueColor);
        value.setTypeface(Typeface.create("sans-serif-black",Typeface.NORMAL));value.setLetterSpacing(selector?-.035f:-.045f);value.setGravity(Gravity.END);value.setMaxLines(2);value.setMinWidth(0);row.addView(value,new LinearLayout.LayoutParams(-2,-2));return row;
    }
    private void loadCard(String id){header("Cobrar por transferencia");note("Cargando QR…",a.MUTED);request(null,id,result->card(id,result),()->loadCard(id));}
    private void card(String id,JSONObject account){
        boolean demo=account.optBoolean("previewOnly"),configured=demo?account.optBoolean("configured"):!account.isNull("image")&&!account.optString("image").isEmpty();
        if(!configured){error("La cuenta fue desactivada. Selecciona otra.",this::loadSelector);return;}
        String label=id.equals("other")?account.optString("label","Otra entidad"):PaymentAccountStyle.NAMES[PaymentAccountStyle.index(id)];
        if(!(selectedEpoch==a.apiSession().epoch&&selectedDraft.equals(a.draftId)&&id.equals(selectedId)&&selectedRevision==account.optLong("revision")))a.photo="";
        selectedId=id;selectedName=label;selectedEpoch=a.apiSession().epoch;selectedDraft=a.draftId;selectedRevision=account.optLong("revision");a.render();
        header("Cobrar por transferencia");back("‹ Cambiar entidad",this::loadSelector);panel.addView(amountBar(PaymentAccountStyle.of(id)));spacing(panel,13);
        PaymentAccountStyle style=PaymentAccountStyle.of(id);int i=PaymentAccountStyle.index(id);
        String holder=demo?"Comercio de prueba":account.optString("holder");
        String accountText=demo?"Datos ocultos en modo pruebas":account.optString("account");
        String kind="account".equals(account.optString("kind"))?"Número de cuenta":"Llave";
        Bitmap bitmap=demo?null:decode(account.optString("image"));
        if(!demo&&bitmap==null){error("La imagen QR no es válida. Revisa la cuenta en Ajustes.",this::loadSelector);return;}
        FrameLayout frame=new FrameLayout(a);frame.setBackground(surface(style.paper,style.posterBorder,18));frame.setClipToOutline(true);
        if(i==2){GradientDrawable g=new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,new int[]{0xfffafafb,0xfff2f3f7});g.setCornerRadius(dp(18));g.setStroke(dp(1),style.posterBorder);frame.setBackground(g);frame.addView(new PosterDecor(a,2),new FrameLayout.LayoutParams(-1,-1));}
        LinearLayout poster=a.vertical();poster.setGravity(Gravity.CENTER_HORIZONTAL);poster.setPadding(dp(16),dp(i==2?27:i==1||i==3?23:20),dp(16),dp(i==1||i==2?25:20));frame.addView(poster,new FrameLayout.LayoutParams(-1,-2));panel.addView(frame,new LinearLayout.LayoutParams(-1,-2));
        if(i<4)brand(poster,i,style.ink);else {
            LinearLayout title=new LinearLayout(a);title.setGravity(Gravity.CENTER_VERTICAL);TextView name=strong(label,23,ACCENT);title.addView(name,new LinearLayout.LayoutParams(0,-2,1));title.addView(label("COBRO",10,ACCENT,false));poster.addView(title);spacing(poster,15);
        }
        switch(i){
            case 0:
                posterText(poster,"Paga aquí",22,0xff630ca9,true,8,5);
                posterText(poster,"Escanea el código desde tu banco.",12,0xff630ca9,false,0,16);
                LinearLayout nu=a.vertical();nu.setGravity(Gravity.CENTER_HORIZONTAL);nu.setPadding(dp(1),dp(8),dp(1),dp(1));nu.setBackground(surface(Color.WHITE,0xff8a4ebd,17));nu.setClipToOutline(true);
                addCentered(poster,nu,272);addCentered(nu,qr(bitmap,demo,label,0),245);
                LinearLayout strip=a.vertical();strip.setGravity(Gravity.CENTER);strip.setPadding(dp(8),dp(9),dp(8),dp(9));strip.setBackgroundColor(0xff741ab8);strip.addView(center(kind+" asociada",12,Color.WHITE,false));strip.addView(center(accountText,15,Color.WHITE,true));nu.addView(strip,new LinearLayout.LayoutParams(-1,-2));
                posterText(poster,holder,16,0xff291435,true,12,4);
                accountBox(poster,kind,accountText,0xfff9f6fc,0xff963dd2,0xff630ca9,0xff630ca9,true,10);break;
            case 1:
                FrameLayout stack=new FrameLayout(a);stack.setPadding(dp(8),dp(8),dp(8),dp(8));stack.setClipChildren(false);View paper=new View(a);paper.setBackground(a.bg(0xffece5f2,11));paper.setRotation(-3);stack.addView(paper,new FrameLayout.LayoutParams(-1,-1));
                stack.addView(qr(bitmap,demo,label,4),new FrameLayout.LayoutParams(-1,-2));spacing(poster,12);addCentered(poster,stack,266);spacing(poster,19);
                posterText(poster,holder,19,0xff311031,true,0,4);posterText(poster,kind+" · "+accountText,17,0xff311031,false,5,8).setTextIsSelectable(!demo);posterText(poster,"Escanea para transferir.",12,0xff311031,false,6,10);break;
            case 2:
                posterText(poster,"Escanea para pasar plata a:",18,0xff2e2528,true,8,5);posterText(poster,holder,21,0xffd81530,true,11,15);
                addCentered(poster,qr(bitmap,demo,label,2),260);spacing(poster,17);
                posterText(poster,"También puedes usar la siguiente "+("Llave".equals(kind)?"llave":"cuenta")+":",12,0xff2e2528,false,6,10);
                posterText(poster,accountText,21,0xffd31930,true,6,15).setTextIsSelectable(!demo);break;
            case 3:
                posterText(poster,"Paga con tu",26,Color.WHITE,false,8,0);posterText(poster,"código QR",26,Color.WHITE,true,0,19);
                FrameLayout banco=new FrameLayout(a);banco.setClipChildren(false);FrameLayout.LayoutParams qrSpace=new FrameLayout.LayoutParams(-1,-2);qrSpace.topMargin=dp(14);qrSpace.bottomMargin=dp(14);banco.addView(qr(bitmap,demo,label,0),qrSpace);banco.addView(new PosterDecor(a,3),new FrameLayout.LayoutParams(-1,-1));addCentered(poster,banco,268);
                posterText(poster,holder,18,Color.WHITE,true,18,8);accountBox(poster,kind,accountText,0xff282724,0xff7c7350,0xffe0d9bd,0xffffdf4d,false,0);
                posterText(poster,"Escanea desde tu entidad financiera.",12,Color.WHITE,false,6,10);
                View stripe=new View(a);GradientDrawable line=new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,new int[]{0xffffdf38,0xfffa8044,0xff57c6dd});line.setCornerRadius(dp(8));stripe.setBackground(line);poster.addView(stripe,new LinearLayout.LayoutParams(-1,dp(5)));break;
            default:
                posterText(poster,"Paga por transferencia",19,Color.WHITE,true,8,16);addCentered(poster,qr(bitmap,demo,label,0),246);
                posterText(poster,holder,18,Color.WHITE,true,12,4);accountBox(poster,kind,accountText,0xff39364d,0xff39364d,0xffe6ddff,0xffe6ddff,false,9);
        }
        note(demo?"Modo pruebas: no se muestra el QR real ni la llave.":"Comprueba el titular, el monto y el ingreso del dinero en el banco. El QR no verifica el pago.",MUTED);
        addButton(panel,amount()<0?"Definir monto en caja":"Continuar al comprobante",true,()->{boolean valid=amount()>=0;dialog.dismiss();if(valid&&a.transfer)a.takeSaleProof();});
    }
    private TextView posterText(LinearLayout parent,String value,int size,int color,boolean bold,int top,int bottom){TextView v=center(value,size,color,bold);LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.topMargin=dp(top);lp.bottomMargin=dp(bottom);parent.addView(v,lp);return v;}
    private void addCentered(LinearLayout parent,View v,int maxWidth){int available=a.getResources().getDisplayMetrics().widthPixels-dp(66);LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(Math.min(dp(maxWidth),Math.max(dp(120),available)),-2);lp.gravity=Gravity.CENTER_HORIZONTAL;parent.addView(v,lp);}
    private void brand(LinearLayout parent,int i,int color){
        LinearLayout logos=new LinearLayout(a);logos.setGravity(Gravity.CENTER);
        float total=i==3?99+172+19:117+(i==0?72:i==1?47:68)+31;
        int available=a.getResources().getDisplayMetrics().widthPixels-dp(72);float scale=Math.min(1f,available/(dp(Math.round(total))*1f));
        logos.addView(logo(i==2?R.drawable.pay_breb_davi:R.drawable.pay_breb),new LinearLayout.LayoutParams(Math.round(dp(i==3?99:117)*scale),dp(40)));
        View divider=new View(a);divider.setBackgroundColor(color);divider.setAlpha(.35f);LinearLayout.LayoutParams div=new LinearLayout.LayoutParams(dp(1),dp(i==3?27:36));div.setMargins(dp(i==3?9:15),0,dp(i==3?9:15),0);logos.addView(divider,div);
        logos.addView(logo(LOGOS[i]),new LinearLayout.LayoutParams(Math.round(dp(i==0?72:i==1?47:i==2?68:172)*scale),dp(i==2?53:i==1?40:i==3?31:49)));parent.addView(logos,new LinearLayout.LayoutParams(-1,-2));spacing(parent,18);
    }
    private View qr(Bitmap bitmap,boolean demo,String name,int border){
        FrameLayout frame=new FrameLayout(a){
            @Override protected void onMeasure(int wSpec,int hSpec){
                int w=MeasureSpec.getSize(wSpec);if(w>0)super.onMeasure(wSpec,MeasureSpec.makeMeasureSpec(w,MeasureSpec.EXACTLY));else super.onMeasure(wSpec,hSpec);
            }
        };int color=border==4?0xffe9e0ee:border==2?0xffd62437:Color.WHITE;
        GradientDrawable bg=surface(Color.WHITE,color,9);if(border>0)bg.setStroke(dp(border),color);frame.setBackground(bg);frame.setPadding(dp(9+border),dp(9+border),dp(9+border),dp(9+border));
        if(demo){TextView placeholder=center("MODO PRUEBA\nQR real oculto\nNo realizar pagos",16,0xff282724,true);frame.addView(placeholder,new FrameLayout.LayoutParams(-1,-1));}
        else {ImageView im=new ImageView(a);im.setImageBitmap(bitmap);im.setScaleType(ImageView.ScaleType.FIT_CENTER);im.setContentDescription("Código QR de "+name);frame.addView(im,new FrameLayout.LayoutParams(-1,-1));im.setOnClickListener(v->enlarge(bitmap,name));}
        return frame;
    }
    private void accountBox(LinearLayout poster,String kind,String value,int fill,int border,int titleColor,int textColor,boolean inline,int top){
        LinearLayout box=a.vertical();box.setPadding(dp(11),dp(9),dp(11),dp(9));box.setBackground(surface(fill,border,10));
        TextView key=label(kind,12,titleColor,false);TextView account=strong(value,17,textColor);account.setTextIsSelectable(!a.test);
        if(inline){LinearLayout row=new LinearLayout(a);row.setGravity(Gravity.CENTER_VERTICAL);row.addView(key);LinearLayout.LayoutParams ap=new LinearLayout.LayoutParams(0,-2,1);ap.leftMargin=dp(6);row.addView(account,ap);box.addView(row);}else{box.addView(key);spacing(box,4);box.addView(account);}
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.topMargin=dp(top);poster.addView(box,lp);
    }
    /** Decorative strokes placed outside the QR image's quiet zone. */
    private final class PosterDecor extends View{
        private final Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);private final int bank;
        PosterDecor(android.content.Context c,int bank){super(c);this.bank=bank;setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);}
        @Override protected void onDraw(Canvas c){super.onDraw(c);float w=getWidth(),h=getHeight();if(bank==2){
            p.setStyle(Paint.Style.STROKE);p.setStrokeWidth(dp(2));p.setColor(0xb3eeba42);c.drawOval(new RectF(-w*.72f,-dp(124),w*.68f,dp(81)),p);p.setStyle(Paint.Style.FILL);
            p.setShader(new LinearGradient(0,h-dp(24),w,h,0xffe70f25,0xffff5f91,Shader.TileMode.CLAMP));c.drawOval(new RectF(-w*.12f,h-dp(25),w*1.12f,h+dp(35)),p);p.setShader(null);
        }else{p.setStyle(Paint.Style.FILL);c.save();c.clipRect(0,0,w,dp(14));c.rotate(16,dp(4),dp(6));p.setColor(0xffffda2c);c.drawRoundRect(new RectF(dp(2),dp(1),dp(58),dp(7)),dp(4),dp(4),p);p.setColor(0xffff8743);c.drawRoundRect(new RectF(dp(2),dp(8),dp(58),dp(14)),dp(4),dp(4),p);c.restore();c.save();c.clipRect(0,h-dp(14),w,h);c.rotate(-10,w-dp(4),h-dp(6));p.setColor(0xff57c7df);c.drawRoundRect(new RectF(w-dp(55),h-dp(7),w-dp(2),h-dp(1)),dp(4),dp(4),p);c.restore();}
        }
    }
    private void enlarge(Bitmap bitmap,String label){ImageView im=new ImageView(a);im.setBackgroundColor(Color.WHITE);im.setPadding(dp(10),dp(10),dp(10),dp(10));im.setScaleType(ImageView.ScaleType.FIT_CENTER);im.setImageBitmap(bitmap);im.setAdjustViewBounds(true);new MaterialAlertDialogBuilder(a).setTitle(label+" · QR").setView(im).setPositiveButton("Cerrar",null).show();}
    void showSettings(){if(a.test){new MaterialAlertDialogBuilder(a).setTitle("Cuentas de cobro QR").setMessage("Cambia a modo real para configurar las cuentas de cobro del negocio.").setPositiveButton("Aceptar",null).show();return;}open("Cuentas de cobro QR");loadSettings();}
    private void loadSettings(){header("Cuentas de cobro QR");note("Consultando servidor…",a.MUTED);request(null,null,this::settings,this::loadSettings);}
    private void settings(JSONObject response){
        header("Cuentas de cobro QR");note("Configura dónde recibes transferencias.",MUTED);
        JSONArray rows=response.optJSONArray("accounts");
        for(int i=0;i<5;i++){final String id=PaymentAccountStyle.IDS[i];JSONObject entry=accountIn(rows,id);boolean active=entry.optBoolean("configured");LinearLayout row=new LinearLayout(a);row.setGravity(Gravity.CENTER_VERTICAL);row.setPadding(dp(10),dp(11),dp(10),dp(11));row.setBackground(surface(0xff25242d,0xff36343e,15));row.setMinimumHeight(dp(60));
            PaymentAccountStyle style=PaymentAccountStyle.of(id);if(i<4){ImageView img=logo(LOGOS[i]);img.setPadding(dp(5),dp(5),dp(5),dp(5));img.setBackground(a.bg(style.paper,10));row.addView(img,new LinearLayout.LayoutParams(dp(43),dp(43)));}else{TextView icon=center("+",23,DARK,true);icon.setBackground(a.bg(ACCENT,13));row.addView(icon,new LinearLayout.LayoutParams(dp(43),dp(43)));}
            LinearLayout col=a.vertical();col.setPadding(dp(10),0,0,0);col.addView(label(PaymentAccountStyle.NAMES[i],15,INK,true));spacing(col,3);col.addView(label(active?(i==4?entry.optString("label"):"QR y datos guardados"):"Sin configurar",11,MUTED,false));row.addView(col,new LinearLayout.LayoutParams(0,-2,1));TextView pill=label(active?"Activo":"Configurar",11,active?0xffa6dac4:MUTED,false);pill.setPadding(dp(8),dp(5),dp(8),dp(5));pill.setBackground(a.bg(active?0xff26372f:0xff393743,12));row.addView(pill);panel.addView(row);spacing(panel,8);row.setFocusable(true);row.setOnClickListener(v->loadEdit(id));
        }
        note("Carga la imagen original de tu QR, el titular y la llave o número de cuenta. Se guardarán en el servidor.",MUTED);button("Cerrar",()->dialog.dismiss());
    }
    private void loadEdit(String id){header("Configurar cuenta");note("Cargando datos…",a.MUTED);request(null,id,res->edit(id,res),()->loadEdit(id));}
    private EditText input(String title,String value,int max){
        TextView caption=label(title,12,MUTED,false);panel.addView(caption);spacing(panel,6);
        EditText v=new TextInputEditText(a);v.setSingleLine(true);v.setInputType(InputType.TYPE_CLASS_TEXT);v.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(max)});v.setText(value);v.setTextColor(INK);v.setTextSize(14);v.setTypeface(a.regular);v.setPadding(dp(12),dp(11),dp(12),dp(11));v.setMinHeight(dp(44));v.setBackground(surface(0xff14141b,0xff35333e,12));panel.addView(v,new LinearLayout.LayoutParams(-1,-2));spacing(panel,12);return v;
    }
    private void edit(String id,JSONObject account){
        header("Configurar "+PaymentAccountStyle.NAMES[PaymentAccountStyle.index(id)]);back("‹ Volver a cuentas",this::loadSettings);
        int index=PaymentAccountStyle.index(id);LinearLayout intro=new LinearLayout(a);intro.setGravity(Gravity.CENTER_VERTICAL);intro.setPadding(dp(12),dp(10),dp(12),dp(10));intro.setBackground(surface(0xff1e1e25,0xff35333e,20));
        if(index<4){ImageView icon=logo(LOGOS[index]);icon.setPadding(dp(4),dp(4),dp(4),dp(4));icon.setBackground(a.bg(PaymentAccountStyle.selectorPaper(index),13));intro.addView(icon,new LinearLayout.LayoutParams(dp(43),dp(43)));}else{TextView icon=center("+",23,DARK,true);icon.setBackground(a.bg(ACCENT,13));intro.addView(icon,new LinearLayout.LayoutParams(dp(43),dp(43)));}
        LinearLayout names=a.vertical();names.setPadding(dp(10),0,0,0);names.addView(label(PaymentAccountStyle.NAMES[index],17,INK,true));spacing(names,3);names.addView(label("Cuenta de cobro",12,MUTED,false));intro.addView(names);panel.addView(intro);spacing(panel,8);
        EditText label=id.equals("other")?input("Nombre de la entidad",account.optString("label"),60):null;
        EditText holder=input("Titular",account.optString("holder"),100);
        panel.addView(label("Tipo de dato",12,MUTED,false));spacing(panel,6);Spinner kind=new Spinner(a);ArrayAdapter<String> adapter=new ArrayAdapter<>(a,android.R.layout.simple_spinner_dropdown_item,new String[]{"Llave","Número de cuenta"});kind.setAdapter(adapter);kind.setSelection("account".equals(account.optString("kind"))?1:0);FrameLayout kindBox=new FrameLayout(a);kindBox.setBackground(surface(0xff14141b,0xff35333e,12));kind.setBackgroundColor(Color.TRANSPARENT);kind.setPadding(dp(12),0,dp(34),0);kindBox.addView(kind,new FrameLayout.LayoutParams(-1,-1));TextView chevron=center("⌄",20,MUTED,false);chevron.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);kindBox.addView(chevron,new FrameLayout.LayoutParams(dp(32),-1,Gravity.END));panel.addView(kindBox,new LinearLayout.LayoutParams(-1,dp(44)));spacing(panel,12);
        EditText value=input("Llave o número de cuenta",account.optString("account"),100);
        LinearLayout upload=a.vertical();upload.setGravity(Gravity.CENTER_HORIZONTAL);upload.setPadding(dp(10),dp(10),dp(10),dp(10));GradientDrawable outline=surface(SHEET,0xff696376,15);outline.setStroke(dp(1),0xff696376,dp(5),dp(4));upload.setBackground(outline);panel.addView(upload,new LinearLayout.LayoutParams(-1,-2));
        upload.addView(center("Imagen de QR",15,INK,true));spacing(upload,8);
        ImageView preview=new ImageView(a);preview.setBackground(a.bg(Color.WHITE,9));preview.setScaleType(ImageView.ScaleType.FIT_CENTER);preview.setAdjustViewBounds(true);preview.setPadding(dp(8),dp(8),dp(8),dp(8));upload.addView(preview,new LinearLayout.LayoutParams(dp(130),dp(130)));
        Bitmap existing=account.isNull("image")?null:decode(account.optString("image"));if(existing!=null)preview.setImageBitmap(existing);
        MaterialButton choose=styledButton("Seleccionar imagen",false,this::pick);LinearLayout.LayoutParams cp=new LinearLayout.LayoutParams(-1,-2);cp.topMargin=dp(8);upload.addView(choose,cp);spacing(upload,8);
        upload.addView(center("PNG o JPG · imagen original · máximo 1 MiB",12,MUTED,false));
        TextView status=label(existing==null?"Sin imagen seleccionada":"QR guardado",13,ACCENT,false);status.setPadding(dp(8),dp(8),dp(8),dp(8));panel.addView(status);
        MaterialButton save=styledButton("Guardar cuenta",true,this::save);boolean has=existing!=null;
        LinearLayout savebar=new LinearLayout(a);if(has){MaterialButton remove=styledButton("Desactivar",false,()->{Edit expected=edit;new MaterialAlertDialogBuilder(a).setTitle("Desactivar cuenta").setMessage("Se retirará esta cuenta de cobro de todos los dispositivos.").setNegativeButton("Cancelar",null).setPositiveButton("Desactivar",(d,w)->{if(edit==expected&&expected!=null)savePayload(a.obj("bank",expected.id,"revision",expected.revision,"remove",true));}).show();});LinearLayout.LayoutParams rp=new LinearLayout.LayoutParams(0,-2,1);rp.rightMargin=dp(8);savebar.addView(remove,rp);}
        savebar.addView(save,new LinearLayout.LayoutParams(0,-2,2));panel.addView(savebar,new LinearLayout.LayoutParams(-1,-2));
        edit=new Edit(id,account.optLong("revision"),panel,holder,value,label,kind,preview,save,choose,status,has);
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
