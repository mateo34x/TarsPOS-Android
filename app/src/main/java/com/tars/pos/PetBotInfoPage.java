package com.tars.pos;
import android.widget.*;
import org.json.*;
final class PetBotInfoPage extends InstallerPage {
    private final EditText address,maps,bath,products,ranges;
    private final android.view.View save;
    PetBotInfoPage(MainActivity a){
        super(a,"Información del bot",a::closeInstallerPage);
        body.addView(PetUI.action(a,"TARS Intelligence","more",true,()->{IntelligenceSettingsPage p=new IntelligenceSettingsPage(a);p.show();p.load();}),new LinearLayout.LayoutParams(-1,a.dp(48)));
        LinearLayout location=PetUI.card(a,body);location.addView(a.text("Ubicación",18,a.INK,true));address=field(location,"Dirección del negocio",2);maps=field(location,"Enlace de Google Maps",2);
        LinearLayout faq=PetUI.card(a,body);faq.addView(a.text("Información del servicio",18,a.INK,true));bath=field(faq,"¿Qué incluye el baño?",4);products=field(faq,"Productos que utilizamos",4);
        LinearLayout prices=PetUI.card(a,body);prices.addView(a.text("Rangos de precios por raza",18,a.INK,true));prices.addView(a.text("Una línea por raza y servicio. Ejemplo: Cocker | Baño | 35000 | 50000. Valores aproximados en COP.",13,a.MUTED,false));ranges=field(prices,"Raza | Servicio | Mínimo | Máximo",7);
        body.addView(status);save=PetUI.action(a,"Guardar información","check",true,this::save);save.setEnabled(false);body.addView(save,new LinearLayout.LayoutParams(-1,a.dp(48)));
    }
    private EditText field(LinearLayout p,String hint,int lines){EditText e=new EditText(activity);e.setHint(hint);e.setTextColor(activity.INK);e.setHintTextColor(activity.MUTED);e.setTextSize(14);e.setMinLines(lines);e.setGravity(android.view.Gravity.TOP);e.setPadding(activity.dp(12),activity.dp(12),activity.dp(12),activity.dp(12));e.setBackground(activity.bg(PetUI.BG,12));LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.topMargin=activity.dp(10);p.addView(e,lp);return e;}
    void load(){call("pet-agenda",activity.obj("action","botInfo"),v->{if(v==null)return;address.setText(v.optString("address"));maps.setText(v.optString("maps"));bath.setText(v.optString("bath"));products.setText(v.optString("products"));JSONArray rows=v.optJSONArray("ranges");StringBuilder out=new StringBuilder();if(rows!=null)for(int i=0;i<rows.length();i++){JSONObject x=rows.optJSONObject(i);if(x==null)continue;if(out.length()>0)out.append("\n");out.append(x.optString("breed")).append(" | ").append(x.optString("service")).append(" | ").append(x.optLong("min")).append(" | ").append(x.optLong("max"));}ranges.setText(out);save.setEnabled(true);});}
    private void save(){try{JSONArray rows=new JSONArray();for(String line:ranges.getText().toString().split("\\r?\\n")){if(line.trim().isEmpty())continue;String[] p=line.split("\\|",-1);if(p.length!=4)throw new IllegalArgumentException();long min=Long.parseLong(p[2].trim()),max=Long.parseLong(p[3].trim());if(min<0||max<min)throw new IllegalArgumentException();rows.put(activity.obj("breed",p[0].trim(),"service",p[1].trim(),"min",min,"max",max));}JSONObject info=activity.obj("address",address.getText().toString(),"maps",maps.getText().toString(),"bath",bath.getText().toString(),"products",products.getText().toString(),"ranges",rows);call("pet-agenda",activity.obj("action","setBotInfo","info",info),v->{if(v!=null)status.setText(v.optString("message"));});}catch(Exception e){status.setText("Revisa cada línea de raza | servicio | mínimo | máximo");}}
}
