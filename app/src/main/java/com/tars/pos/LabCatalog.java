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

/** Server-backed product catalog with photos stored privately on this device. */
final class LabCatalog {
    static final int PICK=6104;
    private static final ExecutorService IO=Executors.newSingleThreadExecutor();
    private static final String FOOD="M3 12H21C20 23 4 23 3 12Z M8 21H16 M5 12Q6 8 9 9Q12 6 15 9Q18 8 19 12 M8 6C6 4 10 4 8 2 M12 6C10 4 14 4 12 2 M16 6C14 4 18 4 16 2";
    private static final String EDIT="M4 16L16 4Q18 2 20 4Q22 6 20 8L8 20L3 21Z M14 6L18 10";
    private static final String TRASH="M3 6H21 M9 6V3H15V6 M5 6L6 21H18L19 6 M10 10V17M14 10V17";
    private static final String UP="M7 17H5C0 17 0 10 5 9C7 1 17 1 19 9C24 10 24 17 19 17H17 M12 21V10L8 14M12 10L16 14";
    final MainActivity a;
    final FrameLayout host;
    final SharedPreferences prefs;
    final View fab;
    Editor editor;
    boolean visible;
    int d(int n){return a.dp(n);}
    LabCatalog(MainActivity activity){
        a=activity;
        prefs=a.getSharedPreferences("catalog_photos",0);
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
    String photoKey(int index){
        String identity=android.util.Base64.encodeToString(a.hashInboxKey(a.token),android.util.Base64.NO_WRAP);
        return a.serverHost+":"+identity+":"+index;
    }
    void toast(String message){Toast.makeText(a,message,Toast.LENGTH_SHORT).show();}
    void update(int y){
        boolean show=a.dashboardAuthenticated && a.data!=null && a.data.has("catalogRevision") && "Productos".equals(a.tab) && y<=0;
        if(show==visible)return;
        visible=show;
        fab.animate().cancel();
        fab.setEnabled(show);
        if(show){
            a.scroll.setClipToPadding(true);
            a.scroll.setPadding(0,0,0,d(80));
            fab.setAlpha(0);
            fab.setVisibility(View.VISIBLE);
        }
        fab.animate().alpha(show?1:0).setDuration(160).withEndAction(()->{
            if(!visible){
                fab.setVisibility(View.GONE);
                a.scroll.setPadding(0,0,0,0);
                a.scroll.setClipToPadding(false);
            }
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
        a.body.setPadding(d(16),0,d(16),d(14));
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
            LinearLayout.LayoutParams cell=new LinearLayout.LayoutParams(0,-2,1);
            if(n%cols!=0)cell.leftMargin=d(10);
            row.addView(card(i,item,space,scale),cell);n++;
        }
        TarsDiagnostics.record(TarsDiagnostics.Event.CATALOG_RENDER,n,0);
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
        String key=photoKey(index);
        String file=prefs.getString(key,"");
        if(!file.isEmpty()){
            ImageView image=image();media.addView(image);load(image,file,400);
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
        long revision=a.data.optLong("catalogRevision");
        remove.setOnClickListener(v->a.confirm("Retirar "+title,"Desaparece del catálogo nuevo, no del historial.",()->
            a.action(a.obj("action","catalog","operation","delete","index",index,"revision",revision),()->{
                a.cart[index]=0;
                prefs.edit().remove(key).apply();
                discard(file);
            },()->{})
        ));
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
            String path=new File(a.getFilesDir(),file).getPath();
            BitmapFactory.Options o=new BitmapFactory.Options();
            o.inJustDecodeBounds=true;BitmapFactory.decodeFile(path,o);
            o.inJustDecodeBounds=false;o.inSampleSize=Math.max(1,o.outWidth/size);
            Bitmap b=BitmapFactory.decodeFile(path,o);
            v.post(()->{if(file.equals(v.getTag()))v.setImageBitmap(b);});
        });
    }
    void discard(String file){if(!file.isEmpty())a.deleteFile(file);}
    void open(int index,JSONObject item){
        if(editor==null){editor=new Editor(index,item);editor.show();}
    }
    void picked(Uri uri){if(editor!=null && uri!=null)editor.read(uri,null);}
    final class Editor {
        final int index;
        final JSONObject product;
        final MainActivity.ApiSession session;
        final long revision;
        final int appendedIndex;
        final BottomSheetDialog dialog=new BottomSheetDialog(a);
        final LinearLayout form=a.vertical();
        final FrameLayout media=new FrameLayout(a);
        final ScrollView viewport=new ScrollView(a);
        final TextView save=a.text("Guardar cambios",16,ON_ACCENT,true);
        EditText name,price;
        String original,current;
        boolean loading,saving,saved;
        Editor(int i,JSONObject p){
            index=i;
            product=p;
            session=a.apiSession();
            revision=a.data.optLong("catalogRevision");
            appendedIndex=a.arr("products").length();
            original=current=p==null?"":prefs.getString(photoKey(index),"");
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
            media.setOnClickListener(v->{if(!loading&&!saving&&!saved)a.pickLabPhoto();});
            media.setOnDragListener((v,event)->{
                if(event.getAction()==DragEvent.ACTION_DRAG_STARTED)
                    return !loading && event.getClipDescription()!=null && event.getClipDescription().hasMimeType("image/*");
                if(event.getAction()==DragEvent.ACTION_DROP && !loading){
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
                if(!saved && !original.equals(current))discard(current);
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
            if(current.isEmpty()){
                GradientDrawable drop=a.bg(0xff2a2639,19);drop.setStroke(d(1),0xff9884c8,d(4),d(4));media.setBackground(drop);
                LinearLayout empty=a.vertical();empty.setGravity(Gravity.CENTER);
                empty.addView(glyph(UP,ACCENT,42,1.4f),-1,d(48));
                empty.addView(center("Añadir foto del producto",15,ACCENT));
                empty.addView(center("Toca para elegir o arrastra una foto aquí",12,MUTED));
                media.addView(empty);media.setContentDescription("Añadir foto");
            }else{
                ImageView image=image();media.addView(image);load(image,current,960);
                LinearLayout change=new LinearLayout(a);change.setBackground(a.bg(0xee191720,18));
                change.setPadding(d(12),d(4),d(12),d(4));change.setGravity(Gravity.CENTER_VERTICAL);
                change.addView(glyph(EDIT,ACCENT,16,2),d(20),d(20));
                change.addView(center(" Cambiar foto",13,INK));
                FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(-2,-2,Gravity.BOTTOM|Gravity.RIGHT);
                lp.setMargins(0,0,d(10),d(10));media.addView(change,lp);media.setContentDescription("Cambiar foto");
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
            if(loading || saving || saved || !"content".equals(uri.getScheme())){
                if(Build.VERSION.SDK_INT>=24 && grant!=null)((DragAndDropPermissions)grant).release();
                return;
            }
            loading=true;save.setEnabled(false);save.setText("Cargando foto…");
            IO.execute(()->{
                String file="product-"+UUID.randomUUID()+".jpg";
                try(FileOutputStream out=a.openFileOutput(file,Context.MODE_PRIVATE)){
                    Bitmap b=decode(uri);
                    if(b==null || !b.compress(Bitmap.CompressFormat.JPEG,90,out))throw new IOException();
                }catch(Exception e){discard(file);}
                finally{if(Build.VERSION.SDK_INT>=24 && grant!=null)((DragAndDropPermissions)grant).release();}
                a.runOnUiThread(()->{
                    if(editor!=this || !dialog.isShowing()){discard(file);return;}
                    loading=false;save.setEnabled(true);save.setText("Guardar cambios");
                    if(!a.getFileStreamPath(file).exists()){toast("No se pudo leer la foto");return;}
                    if(!current.equals(original))discard(current);
                    current=file;preview();
                });
            });
        }
        void submit(){
            if(loading||saving||saved)return;
            if(!a.current(session) || a.data==null || a.data.optLong("catalogRevision",-1)!=revision){
                toast("El catálogo cambió. Vuelve a abrir el producto.");
                dialog.dismiss();
                return;
            }
            String title=name.getText().toString().trim();
            if(title.length()<2){name.setError("Escribe el nombre del producto");return;}
            long value=0;
            try{value=Long.parseLong(price.getText().toString().replace(".",""));}catch(NumberFormatException ignored){}
            if(value<1||value>10000000){price.setError("Precio entre 1 y 10.000.000");return;}
            if(product!=null && title.equals(product.optString("name")) && value==product.optLong("price")){
                storePhoto(index);
                showSuccess();
                return;
            }
            saving=true;
            setSaving(true);
            a.action(a.obj("action","catalog","operation",index<0?"add":"edit","index",index,
                "revision",revision,"name",title,"price",value),()->{
                if(index>=0)a.cart[index]=0;
                storePhoto(appendedIndex);
                showSuccess();
            },()->{
                saving=false;
                if(dialog.isShowing())setSaving(false);
            });
        }
        void setSaving(boolean pending){
            dialog.setCancelable(!pending);
            dialog.getBehavior().setDraggable(!pending);
            save.setEnabled(!pending);
            media.setEnabled(!pending);
            save.setText(pending?"Guardando cambios…":"Guardar cambios");
        }
        void storePhoto(int id){
            SharedPreferences.Editor photos=prefs.edit();
            if(index>=0)photos.remove(photoKey(index));
            if(!current.isEmpty())photos.putString(photoKey(id),current);
            photos.apply();
            if(!current.equals(original))discard(original);
        }
        void showSuccess(){
            saved=true;
            dialog.setCancelable(false);dialog.getBehavior().setDraggable(false);
            save.setEnabled(false);media.setEnabled(false);
            ((android.view.inputmethod.InputMethodManager)a.getSystemService(Context.INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(form.getWindowToken(),0);
            if(a.tab.equals("Productos"))a.render();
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
