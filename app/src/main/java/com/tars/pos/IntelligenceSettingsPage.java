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
  c.addView(activity.text(enabled?"IA activa · atención exclusiva":configured?"Atención automática pausada":"Pendiente de configurar",15,activity.PALE,true));
  c.addView(activity.text("Intelligence atiende cada mensaje. El motor local valida citas, pedidos y pagos; no atiende por su cuenta.",13,activity.MUTED,false));
  ServerEndpoint ep=ServerEndpoint.parse(session.host,session.pin);boolean secure=ep!=null&&ep.encrypted();
  if(!session.test&&secure)activity.button(c,configured?"Cambiar credenciales / verificar":"Configurar Cloudflare",this::configure);
  else c.addView(activity.text("Conecta mediante HTTPS privado y usa modo real para configurar credenciales.",13,activity.MUTED,false));
  if(configured&&!session.test)activity.button(c,enabled?"Pausar atención automática":"Activar atención IA",()->call("intelligence-status",activity.obj("enabled",!enabled),next->{if(next!=null)render(next);}));
  JSONObject autonomous=v.optJSONObject("autonomous");
  LinearLayout engine=activity.vertical();engine.setPadding(activity.dp(16),activity.dp(16),activity.dp(16),activity.dp(16));engine.setBackground(activity.bg(activity.PANEL,20));
  LinearLayout.LayoutParams engineParams=new LinearLayout.LayoutParams(-1,-2);engineParams.topMargin=activity.dp(12);content.addView(engine,engineParams);
  String agentMode=autonomous==null?"legacy":autonomous.optString("mode","legacy");
  boolean agentActive=autonomous!=null&&autonomous.optBoolean("active");
  String agentState=autonomous==null?"Servidor anterior · estado no disponible":"synthetic_lab".equals(agentMode)?"Laboratorio · sin clientes reales":"business_tools".equals(agentMode)?agentActive?"Agente comercial inteligente · activo":"Agente comercial inteligente · disponible pero inactivo":"Motor inteligente no disponible";
  String agentHelp="business_tools".equals(agentMode)?"Interpreta lenguaje natural y elige funciones reales del negocio. El motor local valida datos, precios, pedidos y confirmaciones antes de ejecutar.":"synthetic_lab".equals(agentMode)?"Entorno aislado para validar decisiones sin afectar conversaciones reales.":"Actualiza el servidor para usar el agente comercial con herramientas verificadas.";
  engine.addView(activity.text("Agente comercial",17,activity.INK,true));
  engine.addView(activity.text(agentState,15,activity.PALE,true));
  engine.addView(activity.text(agentHelp,13,activity.MUTED,false));
  JSONObject metrics=v.optJSONObject("metrics"),turns=metrics==null?null:metrics.optJSONObject("autonomousTurns");
  if(turns!=null&&("synthetic_lab".equals(turns.optString("mode"))||"business_tools".equals(turns.optString("mode")))&&turns.optInt("turns")>0){
   String label="business_tools".equals(turns.optString("mode"))?"Atención real":"Laboratorio";
   engine.addView(activity.text(label+": "+turns.optInt("turns")+" interacciones · "+turns.optInt("modelCalls")+" llamadas IA",13,activity.MUTED,false));
   engine.addView(activity.text("Tokens conocidos: "+turns.optLong("knownInputTokens")+" entrada / "+turns.optLong("knownOutputTokens")+" salida",13,activity.MUTED,false));
   if(!turns.isNull("p95ms"))engine.addView(activity.text("Latencia p95: "+turns.optLong("p95ms")+" ms",13,activity.MUTED,false));
  }
  LinearLayout budget=activity.vertical();budget.setPadding(activity.dp(16),activity.dp(16),activity.dp(16),activity.dp(16));budget.setBackground(activity.bg(activity.PANEL,20));LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.topMargin=activity.dp(12);content.addView(budget,p);
  budget.addView(activity.text("Presupuesto diario local",17,activity.INK,true));
  budget.addView(activity.text(v.optInt("used")+" / "+v.optInt("limit")+" consultas",30,activity.PALE,true));
  ProgressBar bar=new ProgressBar(activity,null,android.R.attr.progressBarStyleHorizontal);bar.setMax(Math.max(1,v.optInt("limit")));bar.setProgress(v.optInt("used"));bar.setProgressTintList(android.content.res.ColorStateList.valueOf(activity.PALE));budget.addView(bar);
  budget.addView(activity.text("Compartido entre PET y POS en este Android. Reinicio 19:00 en Colombia. No representa el saldo oficial de Cloudflare.",13,activity.MUTED,false));
  JSONObject m=v.optJSONObject("metrics");if(m!=null){budget.addView(activity.text("Tokens del negocio · hoy UTC",17,activity.INK,true));budget.addView(activity.text(m.optLong("total")+" tokens medidos",26,activity.PALE,true));budget.addView(activity.text("Entrada: "+m.optLong("input")+" · Salida: "+m.optLong("output")+" · Sin medición: "+m.optInt("unmeasured"),13,activity.MUTED,false));if(m.optInt("unassigned")>0)budget.addView(activity.text("Hay consultas anteriores sin datos de tokens.",13,activity.MUTED,false));}
  if(m!=null){JSONObject r=m.optJSONObject("routing");if(r!=null){budget.addView(activity.text("Ruta de atención · hoy UTC",17,activity.INK,true));budget.addView(activity.text("Ruta local anterior: "+r.optLong("local")+" · IA: "+r.optLong("ai")+" · Por aclarar: "+r.optLong("clarify"),16,activity.PALE,true));budget.addView(activity.text("Intelligence dirige cada conversación. El motor comercial solo valida y ejecuta operaciones. Las consultas y tokens se muestran arriba.",13,activity.MUTED,false));}}
  if(session.test)budget.addView(activity.text("En pruebas la IA no realiza consultas.",13,activity.MUTED,false));
 }
 private void configure(){
  ServerEndpoint ep=ServerEndpoint.parse(session.host,session.pin);if(session.test||ep==null||!ep.encrypted())return;
  LinearLayout fields=activity.vertical();fields.setPadding(activity.dp(20),activity.dp(12),activity.dp(20),activity.dp(12));
  EditText account=new EditText(activity);account.setSingleLine(true);account.setHint("Cloudflare Account ID");fields.addView(account);
  EditText token=new EditText(activity);token.setSingleLine(true);token.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);token.setHint("API Token Workers AI");fields.addView(token);
  CheckBox free=new CheckBox(activity);free.setText("Confirmo Workers Free sin facturación de IA");fields.addView(free);
  CheckBox privacy=new CheckBox(activity);privacy.setText("Autorizo enviar consultas filtradas a Cloudflare");fields.addView(privacy);
  fields.addView(activity.text("La clave queda solo en el servidor. Central recibe métricas. Una consulta de prueba se contabiliza.",13,activity.MUTED,false));
  androidx.appcompat.app.AlertDialog d=new com.google.android.material.dialog.MaterialAlertDialogBuilder(activity).setTitle("Activar Intelligence").setView(fields).setNegativeButton("Cancelar",null).setPositiveButton("Guardar y probar",null).create();
  d.setOnDismissListener(w->token.setText(""));d.show();if(d.getWindow()!=null)d.getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
  d.getButton(-1).setOnClickListener(w->{String a=account.getText().toString().trim(),t=token.getText().toString().trim();if(!a.matches("[a-fA-F0-9]{32}")||t.length()<20||!free.isChecked()||!privacy.isChecked()){token.setError("Revisa datos y confirmaciones");return;}
   d.getButton(-1).setEnabled(false);boolean started=call("intelligence-status",activity.obj("action","configure","account",a,"token",t,"freePlanConfirmed",true,"privacyAccepted",true),v->{if(v!=null){d.dismiss();render(v);}else d.getButton(-1).setEnabled(true);});if(!started)d.getButton(-1).setEnabled(true);
  });
 }
}
