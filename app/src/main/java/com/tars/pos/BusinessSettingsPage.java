package com.tars.pos;

import android.content.Intent;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.text.InputType;
import android.util.Base64;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import java.util.LinkedHashMap;
import java.util.Map;
import org.json.JSONObject;

final class BusinessSettingsPage extends InstallerPage {
    static final int LOGO_PICKER = 1904;
    private final Map<String,EditText> fields = new LinkedHashMap<>();
    private JSONObject state;
    private ImageView preview;
    private String selectedLogo;

    BusinessSettingsPage(MainActivity activity) {
        super(activity, "Configuración del negocio", activity::closeInstallerPage);
        body.addView(status);
        activity.button(body, "Consultar configuración", this::load);
    }

    void load() { call("business-settings", null, value -> { if (value != null) render(value); }); }

    private void render(JSONObject value) {
        state = value;
        body.removeAllViews();
        fields.clear();
        selectedLogo = null;
        body.addView(activity.text("Identidad comercial", 20, activity.INK, true));
        add("name","Nombre comercial", InputType.TYPE_CLASS_TEXT);
        add("address","Dirección", InputType.TYPE_CLASS_TEXT);
        add("phone","Teléfono de contacto", InputType.TYPE_CLASS_PHONE);
        add("whatsapp","WhatsApp público", InputType.TYPE_CLASS_PHONE);
        body.addView(activity.text("El número público es independiente de la sesión de WhatsApp vinculada.", 13, activity.MUTED, false));
        preview = new ImageView(activity);
        preview.setAdjustViewBounds(true);
        preview.setMaxHeight(activity.dp(100));
        preview.setContentDescription("Logotipo del negocio");
        body.addView(preview, new LinearLayout.LayoutParams(-1, -2));
        if (!value.isNull("logo")) renderLogo(value.optString("logo"));
        body.addView(activity.text("El logotipo se imprime en blanco y negro. Guarda el negocio para preparar el logo térmico, incluso si ya tenías uno.",13,activity.MUTED,false));
        activity.button(body, "Elegir logotipo", () -> activity.startActivityForResult(
                new Intent(Intent.ACTION_GET_CONTENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE), LOGO_PICKER));
        add("hours","Horarios de atención", InputType.TYPE_CLASS_TEXT);
        body.addView(activity.text("Información publicada para los clientes (máximo 2000 caracteres por campo). Deja vacío si no aplica.",13,activity.MUTED,false));
        add("promotions","Promociones vigentes", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        add("policies","Políticas del negocio", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        CheckBox pickup = option("Recogida", value.optBoolean("pickup"));
        CheckBox delivery = option("Domicilio", value.optBoolean("delivery"));
        activity.button(body, "Guardar negocio", () -> {
            JSONObject payload = activity.obj("revision", state.optInt("revision"), "pickup", pickup.isChecked(), "delivery", delivery.isChecked());
            try {
                for (Map.Entry<String,EditText> entry : fields.entrySet())
                    payload.put(entry.getKey(), entry.getValue().getText().toString().trim());
                String logo=selectedLogo!=null?selectedLogo:state.optString("logo","");
                if (selectedLogo != null) payload.put("logo", selectedLogo);
                if(!logo.isEmpty()&&!"null".equals(logo)&&(selectedLogo!=null||state.isNull("logoRaster"))){
                    JSONObject raster=thermalRaster(logo);
                    if(raster==null){status.setText("No se pudo preparar el logotipo térmico. Elige otra imagen.");return;}
                    payload.put("logoRaster",raster);
                }
            } catch (org.json.JSONException invalid) { status.setText("Revisa los datos."); return; }
            call("business-settings", payload, saved -> {
                if (saved != null) { state = saved; status.setText("Configuración guardada"); activity.refresh(); }
            });
        });
        activity.button(body, "Disponibilidad · " + (value.optBoolean("open") ? "Abierto" : "Cerrado"), () -> {
            activity.closeInstallerPage(); activity.go("Negocio");
        });
        activity.button(body, "Configuración de domicilios", () -> {
            DeliverySettingsPage page = new DeliverySettingsPage(activity, this::show);
            page.show(); page.load();
        });
        activity.button(body, "Menú, mensajes y datos bancarios", activity::openWhatsAppMenu);
        activity.button(body, "Impresora", activity::printerSettings);
        body.addView(status);
    }

    void selectLogo(Uri uri) {
        status.setText("Preparando logotipo…");
        new Thread(() -> {
            String encoded = null;
            try { encoded = activity.encodeMenuImage(uri); } catch (Exception ignored) { }
            String result = encoded;
            activity.runOnUiThread(() -> {
                if (!active()) return;
                if (result == null) { status.setText("Imagen inválida"); return; }
                selectedLogo = result;
                renderLogo(result);
                status.setText("Logotipo listo para guardar");
            });
        }, "tars-logo").start();
    }

    private JSONObject thermalRaster(String encoded){
        try{
            byte[] bytes=Base64.decode(encoded,Base64.DEFAULT);
            BitmapFactory.Options bounds=new BitmapFactory.Options();bounds.inJustDecodeBounds=true;BitmapFactory.decodeByteArray(bytes,0,bytes.length,bounds);
            BitmapFactory.Options opt=new BitmapFactory.Options();opt.inSampleSize=1;
            while(Math.max(bounds.outWidth,bounds.outHeight)/opt.inSampleSize>640)opt.inSampleSize*=2;
            android.graphics.Bitmap source=BitmapFactory.decodeByteArray(bytes,0,bytes.length,opt);
            if(source==null)return null;
            double scale=Math.min(320.0/source.getWidth(),192.0/source.getHeight());
            int w=Math.max(1,(int)Math.round(source.getWidth()*scale)),h=Math.max(1,(int)Math.round(source.getHeight()*scale)),padded=(w+7)&~7;
            android.graphics.Bitmap bmp=android.graphics.Bitmap.createBitmap(padded,h,android.graphics.Bitmap.Config.ARGB_8888);
            android.graphics.Canvas canvas=new android.graphics.Canvas(bmp);canvas.drawColor(android.graphics.Color.WHITE);
            android.graphics.Paint paint=new android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG);
            canvas.drawBitmap(source,null,new android.graphics.Rect((padded-w)/2,0,(padded-w)/2+w,h),paint);
            byte[] packed=new byte[(padded/8)*h];int[] pixels=new int[padded*h];bmp.getPixels(pixels,0,padded,0,0,padded,h);
            for(int y=0;y<h;y++)for(int x=0;x<padded;x++){int rgb=pixels[y*padded+x];int l=299*((rgb>>16)&255)+587*((rgb>>8)&255)+114*(rgb&255);if(l<160000)packed[y*(padded/8)+x/8]|=(byte)(0x80>>(x%8));}
            source.recycle();bmp.recycle();
            return activity.obj("width",padded,"height",h,"data",Base64.encodeToString(packed,Base64.NO_WRAP));
        }catch(Exception failure){return null;}
    }

    private void renderLogo(String encoded) {
        try {
            byte[] bytes = Base64.decode(encoded, Base64.DEFAULT);
            BitmapFactory.Options options = new BitmapFactory.Options();
            options.inSampleSize = 4;
            preview.setImageBitmap(BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options));
        } catch (IllegalArgumentException ignored) { }
    }

    private void add(String key, String label, int type) {
        fields.put(key, activity.assistedInput(body,label,state.optString(key),type));
    }

    private CheckBox option(String label, boolean checked) {
        CheckBox view = new CheckBox(activity);
        view.setText(label); view.setChecked(checked); body.addView(view);
        return view;
    }
}
