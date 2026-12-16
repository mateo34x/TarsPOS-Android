package com.tars.pos;
import android.widget.*;
import org.json.JSONObject;
final class IntelligenceSettingsPage extends InstallerPage{
 private final LinearLayout content;
 IntelligenceSettingsPage(MainActivity a){super(a,"Inteligencia artificial",a::closeInstallerPage);body.addView(status);content=a.vertical();body.addView(content);a.button(body,"Actualizar",this::load);}
 void load(){call("intelligence-status",null,v->{if(v!=null)render(v);});}
 private void render(JSONObject v){
  content.removeAllViews();
  LinearLayout c=activity.vertical();c.setPadding(activity.dp(16),activity.dp(16),activity.dp(16),activity.dp(16));c.setBackground(activity.bg(activity.PANEL,20));content.addView(c);
  c.addView(activity.text("TARS Intelligence",23,activity.INK,true));
  boolean configured=v.optBoolean("configured"),enabled=v.optBoolean("enabled");
  c.addView(activity.text(enabled?"IA activa · reglas primero":configured?"IA desactivada":"Pendiente de configurar en Termux",15,activity.PALE,true));
  c.addView(activity.text("Solo interpreta consultas no reconocidas. No confirma pagos, ventas ni citas.",13,activity.MUTED,false));
  if(configured&&!session.test)activity.button(c,enabled?"Desactivar IA":"Activar IA",()->call("intelligence-status",activity.obj("enabled",!enabled),next->{if(next!=null)render(next);}));
  LinearLayout budget=activity.vertical();budget.setPadding(activity.dp(16),activity.dp(16),activity.dp(16),activity.dp(16));budget.setBackground(activity.bg(activity.PANEL,20));LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.topMargin=activity.dp(12);content.addView(budget,p);
  budget.addView(activity.text("Presupuesto diario local",17,activity.INK,true));
  budget.addView(activity.text(v.optInt("used")+" / "+v.optInt("limit")+" consultas",30,activity.PALE,true));
  ProgressBar bar=new ProgressBar(activity,null,android.R.attr.progressBarStyleHorizontal);bar.setMax(Math.max(1,v.optInt("limit")));bar.setProgress(v.optInt("used"));bar.setProgressTintList(android.content.res.ColorStateList.valueOf(activity.PALE));budget.addView(bar);
  budget.addView(activity.text("Compartido entre PET y POS en este Android. Reinicio 19:00 en Colombia. No representa el saldo oficial de Cloudflare.",13,activity.MUTED,false));
  if(session.test)budget.addView(activity.text("En pruebas la IA no realiza consultas.",13,activity.MUTED,false));
 }
}
