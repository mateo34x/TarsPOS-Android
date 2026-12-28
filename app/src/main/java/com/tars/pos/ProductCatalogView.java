package com.tars.pos;

import android.content.*;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.text.*;
import android.view.*;
import android.widget.*;
import androidx.core.graphics.PathParser;
import com.google.android.material.bottomsheet.BottomSheetDialog;
import com.google.android.material.bottomsheet.BottomSheetBehavior;
import org.json.*;
import java.io.*;
import java.util.UUID;
import java.util.concurrent.*;
import static com.tars.pos.TarsDesign.*;

/** Native catalogue: authoritative server slots, with optional photos stored by the authenticated POS server. */
final class ProductCatalogView {
    static final int PICK=6104;
    private static final ExecutorService IO=Executors.newSingleThreadExecutor();
    private static final String FOOD="M3 12H21C20 23 4 23 3 12Z M8 21H16 M5 12Q6 8 9 9Q12 6 15 9Q18 8 19 12 M8 6C6 4 10 4 8 2 M12 6C10 4 14 4 12 2 M16 6C14 4 18 4 16 2";
    private static final String EDIT="M4 16L16 4Q18 2 20 4Q22 6 20 8L8 20L3 21Z M14 6L18 10";
    private static final String TRASH="M3 6H21 M9 6V3H15V6 M5 6L6 21H18L19 6 M10 10V17M14 10V17";
    private static final String UP="M7 17H5C0 17 0 10 5 9C7 1 17 1 19 9C24 10 24 17 19 17H17 M12 21V10L8 14M12 10L16 14";
    final MainActivity a;
    final FrameLayout host;
    private static final ExecutorService DOWNLOADS=Executors.newFixedThreadPool(3);
    private final android.util.LruCache<String,Bitmap> photoCache=new android.util.LruCache<String,Bitmap>(16*1024*1024){
        @Override protected int sizeOf(String key,Bitmap value){return value.getByteCount();}
    };
    private static final int MAX_PHOTO=1024*1024;
    final View fab;
    Editor editor;
    boolean visible;
    int d(int n){return a.dp(n);}
    ProductCatalogView(MainActivity activity){
        a=activity;
        host=new FrameLayout(a);
        host.addView(a.scroll,new FrameLayout.LayoutParams(-1,-1));
        fab=glyph("M3 12H21M12 3V21",ON_ACCENT,28,2.3f);
        fab.setBackground(a.bg(ACCENT,28));
        fab.setElevation(d(6));
        fab.setContentDescription("Añadir producto");
        fab.setOnClickListener(v->open(-1,null));
        fab.setVisibility(View.GONE);
        FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(d(56),d(56),Gravity.BOTTOM|Gravity.RIGHT);
        lp.setMargins(0,0,d(16),d(16));host.addView(fab,lp);
    }
    boolean photoSupport(){return a.data!=null&&a.data.optBoolean("catalogPhotoSupport");}
    String photoFor(int slot){
        JSONObject photos=a.data==null?null:a.data.optJSONObject("catalogPhotos");
        String id=photos==null?"":photos.optString(String.valueOf(slot),"");
        return id.matches("[a-f0-9]{64}")?id:"";
    }
    // The ID is versioned by the server. Cache only decoded thumbnails in memory.
    void loadRemote(ImageView v,MainActivity.ApiSession session,int index,String id,int size){
        String key=CatalogIdentity.photoKey(session.host,session.pin,session.key,index,id,size);
        v.setTag(key);
        Bitmap cached=photoCache.get(key);
        if(cached!=null){v.setImageBitmap(cached);return;}
        DOWNLOADS.execute(()->{
            try{
                JSONObject result=a.request("catalog-photo",null,session,"&index="+index+"&id="+id,null);
                byte[] bytes=android.util.Base64.decode(result.getString("data"),android.util.Base64.DEFAULT);
                String mime=result.getString("mime");
                if(bytes.length>MAX_PHOTO||!("image/jpeg".equals(mime)||"image/png".equals(mime)))return;
                BitmapFactory.Options o=new BitmapFactory.Options();o.inJustDecodeBounds=true;
                BitmapFactory.decodeByteArray(bytes,0,bytes.length,o);
                if(o.outWidth<=0||o.outHeight<=0||o.outWidth>4096||o.outHeight>4096)return;
                o.inSampleSize=1;while(Math.max(o.outWidth,o.outHeight)/o.inSampleSize>size*2)o.inSampleSize*=2;
                o.inJustDecodeBounds=false;Bitmap bitmap=BitmapFactory.decodeByteArray(bytes,0,bytes.length,o);
                if(bitmap==null)return;
                photoCache.put(key,bitmap);
                v.post(()->{if(a.current(session)&&key.equals(v.getTag()))v.setImageBitmap(bitmap);});
            }catch(Exception ignored){/* Placeholder remains; next refresh can retry. */}
        });
    }
    void toast(String message){Toast.makeText(a,message,Toast.LENGTH_SHORT).show();}
    void update(int y){
        boolean show=a.dashboardAuthenticated && a.data!=null && a.data.has("catalogRevision") && "Productos".equals(a.tab) && y<=0;
        if(show==visible)return;
        visible=show;
        fab.animate().cancel();
        fab.setEnabled(show);
        if(show){fab.setAlpha(0);fab.setVisibility(View.VISIBLE);}
        fab.animate().alpha(show?1:0).setDuration(160).withEndAction(()->{
            if(!visible)fab.setVisibility(View.GONE);
        }).start();
    }
    View glyph(String spec,int color,int size,float width){
        Path path=PathParser.createPathFromPathData(spec);
        Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setColor(color);paint.setStrokeWidth(width);paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeCap(Paint.Cap.ROUND);paint.setStrokeJoin(Paint.Join.ROUND);
        return new View(a){
            protected void onDraw(Canvas canvas){
                float side=Math.min(d(size),Math.min(getWidth(),getHeight()));
                canvas.save();canvas.translate((getWidth()-side)/2,(getHeight()-side)/2);
                canvas.scale(side/24,side/24);canvas.drawPath(path,paint);canvas.restore();
            }
        };
    }
    static String shortPrice(long amount){
        return amount<1000?String.valueOf(amount):java.math.BigDecimal.valueOf(amount,3).stripTrailingZeros().toPlainString()+"K";
    }
    void show(){
        JSONArray ps=a.arr("products");
        int width=(int)(host.getWidth()/a.getResources().getDisplayMetrics().density);
        if(width==0)width=a.getResources().getConfiguration().screenWidthDp;
        float scale=a.getResources().getConfiguration().fontScale;
        int cols=width<340 || scale>1.22f ? 1:2;
        int space=(width-32-(cols-1)*10)/cols;
        a.body.setPadding(d(16),0,d(16),d(92));
        a.body.addView(a.text(photoSupport()?"Catálogo compartido · Caja y WhatsApp. Fotos sincronizadas por el servidor.":"Catálogo compartido · Actualiza el servidor para sincronizar fotos.",13,MUTED,false));
        LinearLayout row=null;
        int n=0;
        for(int i=0;i<ps.length();i++){
            JSONObject item=ps.optJSONObject(i);
            if(item==null||!item.optBoolean("active",true))continue;
            if(n%cols==0){
                row=new LinearLayout(a);
                LinearLayout.LayoutParams line=new LinearLayout.LayoutParams(-1,-2);
                line.bottomMargin=d(12);a.body.addView(row,line);
            }
            LinearLayout.LayoutParams cell=new LinearLayout.LayoutParams(0,-1,1);
            if(n%cols!=0)cell.leftMargin=d(10);
            row.addView(card(i,item,space,scale),cell);n++;
        }
        if(n==0)a.tile("Catálogo vacío","Añade tu primer producto.",SURFACE,null);
        else if(n%cols!=0){
            LinearLayout.LayoutParams gap=new LinearLayout.LayoutParams(0,1,1);gap.leftMargin=d(10);
            row.addView(new Space(a),gap);
        }
    }
    LinearLayout card(int index,JSONObject p,int width,float scale){
        LinearLayout panel=a.vertical();
        panel.setPadding(d(7),d(7),d(7),d(6));
        GradientDrawable bg=a.bg(SURFACE,21);bg.setStroke(d(1),OUTLINE);panel.setBackground(bg);
        FrameLayout media=new FrameLayout(a);
        media.setBackground(a.bg(ACCENT_SURFACE,15));media.setClipToOutline(true);
        media.addView(glyph(FOOD,ACCENT,76,1));
        String file=photoFor(index);
        if(!file.isEmpty()){
            ImageView image=image();media.addView(image);loadRemote(image,a.apiSession(),index,file,400);
        }
        panel.addView(media,-1,d(Math.min(215,width-18)));
        String title=p.optString("name");
        TextView name=a.text(title,16,INK,true);name.setPadding(d(4),d(8),d(4),d(6));
        panel.addView(name,new LinearLayout.LayoutParams(-1,-2,1));
        LinearLayout bar=new LinearLayout(a);bar.setGravity(Gravity.CENTER_VERTICAL);
        TextView price=a.text(shortPrice(p.optLong("price")),22,INK,true);
        price.setPadding(d(3),0,0,0);price.setSingleLine();
        price.setContentDescription(a.money(p.optLong("price")));
        boolean stack=price.getPaint().measureText(price.getText().toString())>d(Math.max(1,width-102));
        if(stack)panel.addView(price);
        bar.addView(stack?new Space(a):price,new LinearLayout.LayoutParams(0,-2,1));
        View edit=action(EDIT,ACCENT,0xff39304c,"Editar "+title);
        edit.setOnClickListener(v->open(index,p));
        View remove=action(TRASH,0xffff939b,0xff42292f,"Eliminar "+title);
        final MainActivity.ApiSession session=a.apiSession();
        final long revision=a.data.optLong("catalogRevision");
        remove.setOnClickListener(v->a.confirm("Retirar "+title,"Desaparece del catálogo nuevo, no del historial.",()->
            a.catalogAction(a.obj("action","catalog","operation","delete","index",index,"revision",revision),session,ok->{
                if(ok){a.cart[index]=0;toast("Producto retirado");}
            })));
        bar.addView(edit,d(42),d(45));bar.addView(remove,d(42),d(45));panel.addView(bar);
        return panel;
    }
    View action(String path,int color,int surface,String desc){
        View v=glyph(path,color,20,2);
        v.setBackground(new android.graphics.drawable.InsetDrawable(a.bg(surface,11),d(3),d(5),d(3),d(5)));
        v.setContentDescription(desc);return v;
    }
    ImageView image(){
        ImageView v=new ImageView(a);v.setScaleType(ImageView.ScaleType.CENTER_CROP);return v;
    }
    void load(ImageView v,String file,int size){
        v.setTag(file);
        IO.execute(()->{
            String path=new File(a.getCacheDir(),file).getPath();
            BitmapFactory.Options o=new BitmapFactory.Options();
            o.inJustDecodeBounds=true;BitmapFactory.decodeFile(path,o);
            o.inJustDecodeBounds=false;o.inSampleSize=Math.max(1,o.outWidth/size);
            Bitmap b=BitmapFactory.decodeFile(path,o);
            v.post(()->{if(file.equals(v.getTag()))v.setImageBitmap(b);});
        });
    }
    void discard(String file){if(!file.isEmpty())new File(a.getCacheDir(),file).delete();}
    void open(int index,JSONObject item){
        if(editor==null && a.dashboardAuthenticated && a.data!=null && a.data.has("catalogRevision")){
            editor=new Editor(index,item);editor.show();
        }
    }
    void picked(Uri uri){if(editor!=null && uri!=null)editor.read(uri,null);}
    final class Editor {
        final int index;
        final JSONObject product;
        final MainActivity.ApiSession session;
        final long revision;
        final boolean supportsPhoto;
        final BottomSheetDialog dialog=new BottomSheetDialog(a);
        final LinearLayout form=a.vertical();
        final FrameLayout media=new FrameLayout(a);
        final ScrollView viewport=new ScrollView(a);
        final TextView save=a.text("Guardar cambios",16,ON_ACCENT,true);
        EditText name,price;
        String original,current;
        boolean loading,saved,submitting,removed;
        Editor(int i,JSONObject p){
            index=i;product=p;session=a.apiSession();revision=a.data.optLong("catalogRevision");
            supportsPhoto=photoSupport();original=photoFor(i);current="";
        }
        TextView center(String s,int size,int color){
            TextView t=a.text(s,size,color,true);t.setGravity(Gravity.CENTER);return t;
        }
        EditText field(String label,String value,int type){
            TextView caption=a.text(label,13,0xffcfccdc,true);
            caption.setPadding(0,d(14),0,d(6));form.addView(caption);
            EditText e=new EditText(a);e.setBackground(a.bg(0xff121217,13));
            e.setSingleLine();e.setInputType(type);e.setTextColor(INK);e.setTextSize(16);
            e.setPadding(d(15),d(9),d(15),d(9));e.setMinHeight(d(48));
            e.setId(View.generateViewId());caption.setLabelFor(e.getId());
            e.setText(value);form.addView(e,-1,-2);return e;
        }
        void show(){
            LinearLayout panel=a.vertical();panel.setBackground(a.bg(SURFACE,26));
            View grip=new View(a);grip.setBackground(a.bg(0xff62616e,2));
            LinearLayout.LayoutParams handle=new LinearLayout.LayoutParams(d(44),d(4));
            handle.gravity=Gravity.CENTER_HORIZONTAL;handle.setMargins(0,d(12),0,d(12));panel.addView(grip,handle);
            form.setPadding(d(20),0,d(20),d(24));
            TextView heading=center(index<0?"Añadir producto":"Editar producto",20,INK);
            heading.setPadding(0,0,0,d(16));form.addView(heading);
            media.setClipToOutline(true);media.setBackground(a.bg(0xff2a2639,19));
            media.setOnClickListener(v->{if(!supportsPhoto){toast("Actualiza el servidor para sincronizar fotos");return;}if(!loading&&!submitting)a.pickCatalogPhoto();});
            media.setOnDragListener((v,event)->{
                if(event.getAction()==DragEvent.ACTION_DRAG_STARTED)
                    return supportsPhoto && !loading && !submitting && event.getClipDescription()!=null && event.getClipDescription().hasMimeType("image/*");
                if(event.getAction()==DragEvent.ACTION_DROP && supportsPhoto && !loading && !submitting){
                    Uri u=event.getClipData().getItemAt(0).getUri();
                    if(u==null || !"content".equals(u.getScheme()))return false;
                    read(u,Build.VERSION.SDK_INT>=24?a.requestDragAndDropPermissions(event):null);
                }
                return true;
            });
            form.addView(media,-1,d(145));preview();
            name=field("Nombre del producto",product==null?"":product.optString("name"),InputType.TYPE_CLASS_TEXT);
            price=field("Precio",product==null?"":a.money(product.optLong("price")).substring(1),InputType.TYPE_CLASS_NUMBER);
            price.setFilters(new InputFilter[]{new InputFilter.LengthFilter(10)});
            price.setPadding(d(15),d(9),d(60),d(9));
            form.removeView(price);
            FrameLayout amount=new FrameLayout(a);amount.addView(price,-1,-2);
            TextView unit=center("COP",13,ACCENT);unit.setPadding(0,0,d(14),0);
            amount.addView(unit,new FrameLayout.LayoutParams(-2,-2,Gravity.END|Gravity.CENTER_VERTICAL));
            form.addView(amount);
            price.addTextChangedListener(new TextWatcher(){
                boolean formatting;
                public void beforeTextChanged(CharSequence s,int start,int count,int after){}
                public void onTextChanged(CharSequence s,int start,int before,int count){}
                public void afterTextChanged(Editable e){
                    if(formatting)return;
                    String raw=e.toString().replace(".","");
                    if(raw.isEmpty())return;
                    try{
                        String value=a.money(Long.parseLong(raw)).substring(1);
                        if(!value.contentEquals(e)){
                            formatting=true;price.setText(value);price.setSelection(price.length());
                        }
                    }catch(NumberFormatException ignored){}finally{formatting=false;}
                }
            });
            save.setBackground(a.bg(ACCENT,17));save.setGravity(Gravity.CENTER);
            save.setMinHeight(d(52));save.setOnClickListener(v->submit());
            LinearLayout.LayoutParams button=new LinearLayout.LayoutParams(-1,-2);
            button.topMargin=d(20);form.addView(save,button);
            viewport.addView(form);panel.addView(viewport);
            dialog.setContentView(panel);
            dialog.setOnDismissListener(v->{
                if(!submitting)discard(current);
                editor=null;
            });
            dialog.getBehavior().setSkipCollapsed(true);
            dialog.getBehavior().setState(BottomSheetBehavior.STATE_EXPANDED);
            dialog.show();
            ((View)panel.getParent()).setBackgroundColor(Color.TRANSPARENT);
            dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        }
        void preview(){
            media.removeAllViews();
            if(current.isEmpty()&&(original.isEmpty()||removed)){
                GradientDrawable drop=a.bg(0xff2a2639,19);drop.setStroke(d(1),0xff9884c8,d(4),d(4));media.setBackground(drop);
                LinearLayout empty=a.vertical();empty.setGravity(Gravity.CENTER);
                empty.addView(glyph(UP,ACCENT,42,1.4f),-1,d(48));
                empty.addView(center("Añadir foto del producto",15,ACCENT));
                empty.addView(center(supportsPhoto?"Toca para elegir o arrastra una foto aquí":"Actualiza el servidor para activar las fotos",12,MUTED));
                media.addView(empty);media.setContentDescription("Añadir foto");
            }else{
                ImageView image=image();media.addView(image);if(!current.isEmpty())load(image,current,960);else loadRemote(image,session,index,original,960);
                LinearLayout change=new LinearLayout(a);change.setBackground(a.bg(0xee191720,18));
                change.setPadding(d(12),d(4),d(12),d(4));change.setGravity(Gravity.CENTER_VERTICAL);
                change.addView(glyph(EDIT,ACCENT,16,2),d(20),d(20));
                change.addView(center(" Cambiar foto",13,INK));
                FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(-2,-2,Gravity.BOTTOM|Gravity.RIGHT);
                lp.setMargins(0,0,d(10),d(10));media.addView(change,lp);media.setContentDescription("Cambiar foto");
                TextView remove=center("Quitar foto",13,INK);remove.setBackground(a.bg(0xee191720,12));remove.setPadding(d(10),d(6),d(10),d(6));
                FrameLayout.LayoutParams left=new FrameLayout.LayoutParams(-2,-2,Gravity.TOP|Gravity.LEFT);left.setMargins(d(8),d(8),0,0);media.addView(remove,left);
                remove.setOnClickListener(v->{if(!loading&&!submitting){discard(current);current="";removed=true;preview();}});
            }
        }
        Bitmap decode(Uri uri)throws IOException{
            if(Build.VERSION.SDK_INT>=28){
                return ImageDecoder.decodeBitmap(ImageDecoder.createSource(a.getContentResolver(),uri),(decoder,info,source)->{
                    int max=Math.max(info.getSize().getWidth(),info.getSize().getHeight());
                    decoder.setTargetSampleSize(Math.max(1,(max+1199)/1200));
                    decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                });
            }
            BitmapFactory.Options opts=new BitmapFactory.Options();opts.inJustDecodeBounds=true;
            try(InputStream in=a.getContentResolver().openInputStream(uri)){BitmapFactory.decodeStream(in,null,opts);}
            opts.inJustDecodeBounds=false;opts.inSampleSize=1;
            while(Math.max(opts.outWidth,opts.outHeight)/opts.inSampleSize>1200)opts.inSampleSize*=2;
            try(InputStream in=a.getContentResolver().openInputStream(uri)){return BitmapFactory.decodeStream(in,null,opts);}
        }
        void read(Uri uri,Object grant){
            if(!supportsPhoto || loading || saved || submitting || !"content".equals(uri.getScheme()))return;
            loading=true;save.setEnabled(false);save.setText("Cargando foto…");
            IO.execute(()->{
                String file="product-"+UUID.randomUUID()+".jpg";
                try(FileOutputStream out=new FileOutputStream(new File(a.getCacheDir(),file))){
                    Bitmap b=decode(uri);
                    if(b==null)throw new IOException();
                    ByteArrayOutputStream bytes=new ByteArrayOutputStream();
                    try{
                        for(int quality=85;quality>=25;quality-=15){
                            bytes.reset();if(!b.compress(Bitmap.CompressFormat.JPEG,quality,bytes))throw new IOException();
                            if(bytes.size()<=MAX_PHOTO)break;
                        }
                        if(bytes.size()==0||bytes.size()>MAX_PHOTO)throw new IOException("Foto demasiado grande");
                        bytes.writeTo(out);
                    }finally{b.recycle();}
                }catch(Exception e){discard(file);}
                finally{if(Build.VERSION.SDK_INT>=24 && grant!=null)((DragAndDropPermissions)grant).release();}
                a.runOnUiThread(()->{
                    if(editor!=this || !dialog.isShowing()){discard(file);return;}
                    loading=false;save.setEnabled(true);save.setText("Guardar cambios");
                    if(!new File(a.getCacheDir(),file).exists()){toast("No se pudo leer la foto");return;}
                    discard(current);
                    current=file;removed=false;preview();
                });
            });
        }
        void submit(){
            if(loading||saved||submitting)return;
            String title=name.getText().toString().trim();
            if(title.length()<2){name.setError("Escribe el nombre del producto");return;}
            long value=0;
            try{value=Long.parseLong(price.getText().toString().replace(".",""));}catch(NumberFormatException ignored){}
            if(value<1||value>10000000){price.setError("Precio entre 1 y 10.000.000");return;}
            if(!a.current(session)||a.data==null||a.data.optLong("catalogRevision")!=revision){
                toast("El catálogo cambió. Cierra y vuelve a abrir el producto.");return;
            }
            final long amount=value;
            final JSONObject payload=a.obj("action","catalog","operation",index<0?"add":"edit","index",index,
                "revision",revision,"name",title,"price",amount);
            try{
                if(!current.isEmpty()){
                    try(InputStream in=new FileInputStream(new File(a.getCacheDir(),current))){
                        ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] buffer=new byte[8192];int n;
                        while((n=in.read(buffer))!=-1){if(out.size()+n>MAX_PHOTO)throw new IOException("Foto demasiado grande");out.write(buffer,0,n);}
                        payload.put("photo",android.util.Base64.encodeToString(out.toByteArray(),android.util.Base64.NO_WRAP));
                    }
                }else if(removed)payload.put("photo",JSONObject.NULL);
            }catch(Exception e){toast("No se pudo preparar la foto");return;}
            submitting=true;save.setEnabled(false);media.setEnabled(false);save.setText("Guardando…");
            dialog.setCancelable(false);dialog.getBehavior().setDraggable(false);
            a.catalogAction(payload,session,ok->{
                submitting=false;
                if(!ok){
                    if(editor==this && dialog.isShowing()){
                        save.setEnabled(true);media.setEnabled(true);save.setText("Guardar cambios");
                        dialog.setCancelable(true);dialog.getBehavior().setDraggable(true);
                    }else discard(current);
                    return;
                }
                saved=true;discard(current);current="";
                if(editor==this && dialog.isShowing())success();
            });
        }
        void success(){
            ((android.view.inputmethod.InputMethodManager)a.getSystemService(Context.INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(form.getWindowToken(),0);
            form.animate().alpha(0).setDuration(220).withEndAction(()->{
                if(!dialog.isShowing())return;
                form.removeAllViews();form.setGravity(Gravity.CENTER);form.setPadding(d(12),d(24),d(12),d(52));
                FrameLayout seal=new FrameLayout(a);
                seal.setBackground(new android.graphics.drawable.Drawable(){
                    final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
                    public void draw(Canvas canvas){
                        paint.setColor(0xffbdf58c);Path path=new Path();
                        float r=getBounds().width()/2f;
                        for(int i=0;i<=180;i++){
                            double t=Math.PI*i/90,rad=r*(.94+.056*Math.cos(8*t));
                            float x=r+(float)(rad*Math.cos(t)),y=r+(float)(rad*Math.sin(t));
                            if(i==0)path.moveTo(x,y);else path.lineTo(x,y);
                        }
                        canvas.drawPath(path,paint);
                    }
                    public int getOpacity(){return PixelFormat.TRANSLUCENT;}
                    public void setAlpha(int alpha){paint.setAlpha(alpha);}
                    public void setColorFilter(ColorFilter filter){paint.setColorFilter(filter);}
                });
                seal.addView(glyph("M3 12L10 19L21 6",0xff094c32,54,3.6f));form.addView(seal,d(104),d(104));
                TextView done=center("¡Listo!",28,INK);done.setPadding(0,d(18),0,0);form.addView(done);
                form.addView(center("🎉 Cambios guardados 🎉",17,INK));
                viewport.scrollTo(0,0);
                form.animate().alpha(1).setDuration(240).withEndAction(()->form.postDelayed(dialog::dismiss,1800)).start();
            }).start();
        }
    }
}
