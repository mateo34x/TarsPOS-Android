package com.tars.pos;
import androidx.appcompat.app.AppCompatActivity;import androidx.appcompat.app.AlertDialog;import androidx.core.view.ViewCompat;import androidx.core.view.WindowInsetsCompat;import android.content.res.ColorStateList;import com.google.android.material.button.MaterialButton;import com.google.android.material.card.MaterialCardView;import com.google.android.material.bottomnavigation.BottomNavigationView;import com.google.android.material.dialog.MaterialAlertDialogBuilder;import com.google.android.material.bottomsheet.BottomSheetDialog;import com.google.android.material.textfield.TextInputLayout;import com.google.android.material.textfield.TextInputEditText;import com.google.android.material.chip.Chip;import android.os.*;import android.graphics.Color;import android.graphics.Typeface;import android.graphics.drawable.GradientDrawable;import android.content.*;import android.view.*;import android.view.inputmethod.InputMethodManager;import android.widget.*;import org.json.*;import java.net.*;import java.io.*;import java.util.*;import java.text.*;
public class MainActivity extends AppCompatActivity {
 ProductCatalogView productCatalog;
 PaymentAccountsView paymentAccounts;
 PaymentAccountsView paymentAccounts(){if(paymentAccounts==null)paymentAccounts=new PaymentAccountsView(this);return paymentAccounts;}
 void takeSaleProof(){try{startActivityForResult(new Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE),31);}catch(Exception e){Toast.makeText(this,"Cámara no disponible",Toast.LENGTH_LONG).show();}}
 void pickCatalogPhoto(){
  if(productCatalog==null)return;
  Intent pick=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*");
  try{super.startActivityForResult(pick,ProductCatalogView.PICK);}
  catch(ActivityNotFoundException ex){productCatalog.toast("No se encontró un selector de imágenes");}
 }
 int[] cart=new int[512]; String draftId=java.util.UUID.randomUUID().toString(), photo=""; boolean transfer=false,mixed=false; String transferDraft=""; EditText cashField; TextView change; long cartTotal;
 final int GREEN=TarsDesign.INK, BG=TarsDesign.BG, INK=TarsDesign.INK, MUTED=TarsDesign.MUTED, PANEL=TarsDesign.SURFACE, ACCENT=TarsDesign.ACCENT, GOLD=TarsDesign.ACCENT, WHITE=TarsDesign.SURFACE, PALE=TarsDesign.ACCENT, DARK=TarsDesign.ON_ACCENT; LinearLayout login; ScrollView loginScroll; boolean dashboardAuthenticated=false,manualConnection=false; Intent pendingInboxIntent; BottomNavigationView navigation; LinearLayout saleFooter; MaterialButton saleSubmit; TextView pageTitle; boolean navigating; LinearLayout root,body; TextView status,modeLabel,commerceTitle; ImageView headerServer,headerWhatsApp,headerMode; EditText key,hostField; volatile String serverHost="127.0.0.1"; String serverPin=""; ScrollView scroll; Handler timer=new Handler(); boolean active,busy,test=true; String token="",tab="Inicio"; JSONObject data; long generation=0; final ArrayList<Runnable> ageUpdates=new ArrayList<>();
 Typeface regular,medium,numeric;
 void initFonts(){regular=androidx.core.content.res.ResourcesCompat.getFont(this,R.font.manrope_regular);medium=Typeface.create(androidx.core.content.res.ResourcesCompat.getFont(this,R.font.manrope_medium),Typeface.BOLD);numeric=Typeface.create("sans-serif-medium",Typeface.NORMAL);}
 CharSequence styled(String s){android.text.SpannableString v=new android.text.SpannableString(s);java.util.regex.Matcher m=NUMBER_PATTERN.matcher(s);while(m.find()){v.setSpan(new android.text.style.MetricAffectingSpan(){public void updateDrawState(android.text.TextPaint p){p.setTypeface(numeric);}public void updateMeasureState(android.text.TextPaint p){p.setTypeface(numeric);}},m.start(),m.end(),33);}return v;}
 int dp(int n){return (int)(n*getResources().getDisplayMetrics().density+.5f);} LinearLayout vertical(){LinearLayout l=new LinearLayout(this);l.setOrientation(LinearLayout.VERTICAL);return l;} GradientDrawable bg(int color,int radius){GradientDrawable g=new GradientDrawable();g.setColor(color);g.setCornerRadius(dp(radius));return g;} TextView text(String s,int size,int color,boolean bold){TextView t=new TextView(this);t.setText(s);t.setTextSize(size);t.setTextColor(color);t.setTypeface(bold?medium:regular);t.setPadding(0,dp(3),0,dp(3));return t;}
 MaterialButton control(String label,Runnable r){MaterialButton v=new MaterialButton(this);v.setText(label);v.setTextSize(14);v.setAllCaps(false);v.setTypeface(medium);v.setCornerRadius(dp(TarsDesign.BUTTON_RADIUS));v.setMinHeight(dp(48));v.setInsetTop(0);v.setInsetBottom(0);v.setBackgroundTintList(ColorStateList.valueOf(PALE));v.setTextColor(DARK);v.setOnClickListener(w->r.run());return v;}
 void button(LinearLayout l,String label,Runnable r){MaterialButton v=control(label,r);LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.bottomMargin=dp(10);l.addView(v,p);}
 void nav(LinearLayout l,String label,Runnable r){MaterialButton v=control(label,r);v.setTextSize(13);v.setBackgroundTintList(ColorStateList.valueOf(PALE));LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,dp(48),1);p.setMargins(dp(3),0,dp(3),dp(8));l.addView(v,p);}
 void section(String label){TextView t=text(label,22,INK,true);t.setPadding(0,dp(16),0,dp(8));body.addView(t);}
 TextInputLayout field(String hint,EditText edit){
  TextInputLayout f=new TextInputLayout(this);
  f.setBoxBackgroundMode(TextInputLayout.BOX_BACKGROUND_OUTLINE);
  f.setBoxCornerRadii(dp(16),dp(16),dp(16),dp(16));
  f.setBoxBackgroundColor(BG);f.setHint(hint);f.setExpandedHintEnabled(false);
  f.setDefaultHintTextColor(ColorStateList.valueOf(MUTED));
  f.setHintTextColor(ColorStateList.valueOf(PALE));
  f.setBoxStrokeColorStateList(new ColorStateList(new int[][]{new int[]{android.R.attr.state_focused},new int[]{android.R.attr.state_enabled},new int[]{}},new int[]{PALE,0xff454558,0xff30313D}));
  f.setBoxStrokeWidth(dp(1));f.setBoxStrokeWidthFocused(dp(2));
  CharSequence placeholder=edit.getHint();edit.setHint(null);edit.setBackground(null);
  if(placeholder!=null&&!hint.contentEquals(placeholder))f.setPlaceholderText(placeholder);
  f.setPlaceholderTextColor(ColorStateList.valueOf(MUTED));
  edit.setTextColor(INK);edit.setHintTextColor(MUTED);edit.setTextSize(16);
  edit.setTypeface((edit.getInputType()&15)==2?numeric:regular);
  edit.setMinHeight(dp(58));
  f.addView(edit,new LinearLayout.LayoutParams(-1,-2));edit.setPadding(dp(16),dp(16),dp(16),dp(14));
  int variation=edit.getInputType()&android.text.InputType.TYPE_MASK_VARIATION;
  if((edit.getInputType()&android.text.InputType.TYPE_MASK_CLASS)==android.text.InputType.TYPE_CLASS_TEXT &&
    (variation==android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD||variation==android.text.InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD)){
   f.setEndIconMode(TextInputLayout.END_ICON_PASSWORD_TOGGLE);f.setEndIconTintList(ColorStateList.valueOf(MUTED));
  }
  LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.topMargin=dp(8);p.bottomMargin=dp(8);f.setLayoutParams(p);
  return f;
 }
 void setLoginVisible(boolean visible){
  visible=visible||!dashboardAuthenticated;
  updateHeaderIndicators();
  login.setVisibility(visible?View.VISIBLE:View.GONE);
  if(loginScroll!=null)loginScroll.setVisibility(visible?View.VISIBLE:View.GONE);
  if(productCatalog!=null)productCatalog.host.setVisibility(visible?View.GONE:View.VISIBLE);if(scroll!=null)scroll.setVisibility(visible?View.GONE:View.VISIBLE);if(saleFooter!=null)saleFooter.setVisibility(!visible&&tab.equals("Caja")&&data!=null?View.VISIBLE:View.GONE);
  if(navigation!=null){navigation.setVisibility(visible?View.GONE:View.VISIBLE);if(!visible){navigating=true;navigation.setSelectedItemId(navDestination(tab));navigating=false;}}
 }
 void addLocalNetworkCard(LinearLayout parent,boolean includeURL){LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.topMargin=dp(12);p.bottomMargin=dp(8);parent.addView(new LocalNetworkCard(this,includeURL),p);}
 void technicalSettings(){new TechnicalSettingsPage(this).show();}
 void connectionCard(LinearLayout target,String title,String detail,int icon,Runnable action){
  LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.bottomMargin=dp(12);
  LinearLayout card=cardInto(target,PANEL,lp,action);
  LinearLayout row=new LinearLayout(this);row.setGravity(Gravity.CENTER_VERTICAL);
  ImageView image=glyph(icon,PALE);image.setBackground(bg(0xff29243E,14));row.addView(image,new LinearLayout.LayoutParams(dp(44),dp(44)));
  LinearLayout copy=vertical();copy.setPadding(dp(12),0,dp(8),0);
  copy.addView(text(title,16,INK,true));copy.addView(text(detail,13,MUTED,false));
  row.addView(copy,new LinearLayout.LayoutParams(0,-2,1));row.addView(text("›",24,PALE,true));
  card.addView(row);
 }
 public void onCreate(Bundle b){super.onCreate(b);initFonts();getWindow().setStatusBarColor(BG);getWindow().setNavigationBarColor(WHITE);getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN|WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);serverHost=getPreferences(0).getString("pilotHost","127.0.0.1");serverPin=getPreferences(0).getString("privatePin","");if(ServerEndpoint.parse(serverHost,serverPin)==null)serverHost="127.0.0.1";token=ConnectionSecrets.read(getPreferences(0));test=getPreferences(0).getBoolean("test",true);root=vertical();root.setBackgroundColor(BG);setContentView(root);ViewCompat.setOnApplyWindowInsetsListener(root,(v,insets)->{androidx.core.graphics.Insets bars=insets.getInsets(WindowInsetsCompat.Type.systemBars());androidx.core.graphics.Insets ime=insets.getInsets(WindowInsetsCompat.Type.ime());v.setPadding(bars.left,bars.top,bars.right,Math.max(bars.bottom,ime.bottom));return insets;});ViewCompat.requestApplyInsets(root);
 LinearLayout header=vertical();header.setBackgroundColor(BG);header.setPadding(dp(20),dp(10),dp(20),dp(12));LinearLayout brand=new LinearLayout(this);brand.setGravity(Gravity.CENTER_VERTICAL);TextView logo=text("T",24,DARK,true);logo.setGravity(Gravity.CENTER);logo.setBackground(bg(PALE,16));LinearLayout names=vertical();names.setPadding(0,0,0,0);commerceTitle=text("TARS POS",27,INK,true);commerceTitle.setMaxLines(2);commerceTitle.setEllipsize(android.text.TextUtils.TruncateAt.END);names.addView(commerceTitle);names.addView(text("TARS POS",11,MUTED,true));brand.addView(names,new LinearLayout.LayoutParams(0,-2,1));ImageButton settings=new ImageButton(this);settings.setImageResource(R.drawable.ic_settings);settings.setColorFilter(PALE);settings.setBackground(bg(0xff29243E,16));settings.setPadding(dp(12),dp(12),dp(12),dp(12));settings.setContentDescription("Configuración técnica");settings.setOnClickListener(v->technicalSettings());header.addView(brand);LinearLayout connection=new LinearLayout(this);connection.setGravity(Gravity.CENTER_VERTICAL);status=text("Sin conexión",12,INK,false);status.setVisibility(View.GONE);headerServer=headerIndicator(brand,R.drawable.ic_nav_wifi,"Servidor",()->showHeaderStatus(false));headerWhatsApp=headerIndicator(brand,R.drawable.ic_nav_inbox,"WhatsApp",()->showHeaderStatus(true));headerMode=headerIndicator(brand,R.drawable.ic_lab_mode,"Entorno",()->new MaterialAlertDialogBuilder(this).setTitle("Entorno").setMessage(test?"Pruebas aisladas":commercialServer()?"Operaciones reales":"Simulación").setPositiveButton("Cerrar",null).show());root.addView(header);
 loginScroll=new ScrollView(this);loginScroll.setFillViewport(true);loginScroll.setClipToPadding(false);
 login=vertical();login.setPadding(dp(20),dp(10),dp(20),dp(20));login.setFocusableInTouchMode(true);
 login.addView(text("Bienvenido a TARS",26,INK,true));
 login.addView(text("Conecta el servidor para comenzar a administrar tu negocio.",15,MUTED,false));
 addLocalNetworkCard(login,true);
 LinearLayout.LayoutParams formPosition=new LinearLayout.LayoutParams(-1,-2);formPosition.topMargin=dp(18);formPosition.bottomMargin=dp(16);
 LinearLayout form=cardInto(login,PANEL,formPosition,null);
 form.addView(text("Conexión al servidor",18,INK,true));
 hostField=new TextInputEditText(this);hostField.setSingleLine(true);hostField.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_URI);hostField.setText(serverHost);form.addView(field("Dirección del servidor",hostField));
 key=new TextInputEditText(this);key.setSingleLine(true);key.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);key.setHint(token.isEmpty()?"Introduce tu clave":"Clave guardada");form.addView(field("Clave de acceso",key));
 MaterialButton connectButton=control("Conectar",()->{if(busy){Toast.makeText(this,"Espera la operación actual",Toast.LENGTH_SHORT).show();return;}String h=hostField.getText().toString().trim(),k=key.getText().toString().trim();if(k.isEmpty()&&h.equals(serverHost))k=token;if(!validHost(h)){hostField.setError("Usa 127.0.0.1 o IP Tailscale 100.64–127.x.x");return;}if(!k.matches("[a-f0-9]{64}")){key.setError("Clave individual inválida");return;}if(!h.equals(serverHost)||!k.equals(token)){cart=new int[512];cashDraft="";transferDraft="";mixed=false;transfer=false;photo="";draftId=java.util.UUID.randomUUID().toString();}serverHost=h;serverPin="";token=k;sessionEpoch++;generation++;pageOffset=0;data=null;dashboardAuthenticated=false;manualConnection=false;setLoginVisible(true);((InputMethodManager)getSystemService(INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(key.getWindowToken(),0);refresh();});LinearLayout.LayoutParams cp=new LinearLayout.LayoutParams(-1,dp(54));cp.topMargin=dp(12);form.addView(connectButton,cp);
 connectionCard(login,"Configurar servidor","Guía y comandos de instalación",R.drawable.ic_add,this::installerGuide);
 TextView footer=text("TARS POS · 1.0.4",12,MUTED,false);footer.setGravity(Gravity.CENTER);login.addView(footer);
 loginScroll.addView(login,new ScrollView.LayoutParams(-1,-2));root.addView(loginScroll,new LinearLayout.LayoutParams(-1,0,1));login.requestFocus();

 scroll=new ScrollView(this);scroll.setFillViewport(true);scroll.setOnScrollChangeListener((v,x,y,oldX,oldY)->{if(productCatalog!=null)productCatalog.update(y);if(y!=oldY)lastScrollTouch=android.os.SystemClock.uptimeMillis();});scroll.setOnTouchListener((v,event)->{lastScrollTouch=android.os.SystemClock.uptimeMillis();return false;});scroll.setClipToPadding(false);body=vertical();body.setPadding(dp(16),0,dp(16),dp(14));scroll.addView(body);productCatalog=new ProductCatalogView(this);root.addView(productCatalog==null?scroll:productCatalog.host,new LinearLayout.LayoutParams(-1,0,1));saleFooter=vertical();saleFooter.setBackgroundColor(BG);saleFooter.setPadding(dp(16),dp(8),dp(16),dp(8));saleSubmit=control("Registrar venta",this::submitSale);saleFooter.addView(saleSubmit,new LinearLayout.LayoutParams(-1,dp(54)));saleFooter.setVisibility(View.GONE);root.addView(saleFooter);navigation=new BottomNavigationView(this);navigation.setBackgroundColor(PANEL);navigation.setElevation(0);navigation.setItemActiveIndicatorEnabled(true);navigation.setItemActiveIndicatorColor(ColorStateList.valueOf(TarsDesign.ACCENT_SURFACE));navigation.setItemActiveIndicatorWidth(dp(48));navigation.setItemActiveIndicatorHeight(dp(30));navigation.setItemIconSize(dp(24));navigation.setItemPaddingTop(dp(6));navigation.setItemPaddingBottom(dp(6));navigation.setItemHorizontalTranslationEnabled(false);ViewCompat.setOnApplyWindowInsetsListener(navigation,(v,insets)->insets);ColorStateList navColors=new ColorStateList(new int[][]{new int[]{android.R.attr.state_checked},new int[]{}},new int[]{PALE,TarsDesign.MUTED});navigation.setItemIconTintList(navColors);navigation.setItemTextColor(navColors);navigation.setItemTextAppearanceActive(R.style.TarsNavLabelActive);navigation.setItemTextAppearanceInactive(R.style.TarsNavLabel);navigation.setLabelVisibilityMode(BottomNavigationView.LABEL_VISIBILITY_LABELED);navigation.getMenu().add(0,1,0,"Inicio").setIcon(R.drawable.ic_nav_home);navigation.getMenu().add(0,2,1,"Pedidos").setIcon(R.drawable.ic_nav_receipt);navigation.getMenu().add(0,5,2,"Inbox").setIcon(R.drawable.ic_nav_inbox);navigation.getMenu().add(0,3,3,"Caja").setIcon(R.drawable.ic_nav_wallet);navigation.getMenu().add(0,4,4,"Ajustes").setIcon(R.drawable.ic_nav_sliders);navigation.setOnItemSelectedListener(item->{if(!dashboardAuthenticated)return false;if(!navigating){String[] ts={"Inicio","Pedidos","Caja","Ajustes","Inbox"};go(ts[item.getItemId()-1]);}return true;});LinearLayout.LayoutParams navPosition=new LinearLayout.LayoutParams(-1,-2);navigation.setMinimumHeight(dp(64));navPosition.setMargins(0,0,0,0);root.addView(navigation,navPosition);setLoginVisible(true);render();handleInboxIntent(getIntent());}
 static boolean validHost(String h){if("127.0.0.1".equals(h))return true;if(h==null||!h.matches("100\\.[0-9]{1,3}\\.[0-9]{1,3}\\.[0-9]{1,3}"))return false;String[] parts=h.split("\\.");try{int b=Integer.parseInt(parts[1]);if(b<64||b>127)return false;for(String p:parts){int n=Integer.parseInt(p);if(n>255||!p.equals(Integer.toString(n)))return false;}return true;}catch(Exception e){return false;}}
 static final int PAGE_SIZE=20;
 int pageOffset=0;
 long lastScrollTouch=0;
 static final java.util.regex.Pattern NUMBER_PATTERN=java.util.regex.Pattern.compile("[$#]?[0-9]+(?:[.,:/][0-9]+)*");
 boolean orderScreen(){return !pageFilter().equals("none");}
 static boolean sameScreen(JSONObject a,JSONObject b,String screen){
  if(a==null||b==null)return false;
  if(screen.equals("Inicio")||screen.equals("Caja")||screen.equals("Negocio")||screen.equals("Ajustes")||screen.equals("Productos")||screen.equals("Personal")||screen.equals("Ventas"))return sameJson(a,b,true);
  for(String field:new String[]{"orders","offset","matching","limit","nextOffset"})if(!sameJson(a.opt(field),b.opt(field),false))return false;
  return !screen.equals("Domicilios")||sameJson(a.opt("mode"),b.opt("mode"),false);
 }
 void reloadPage(int offset){pageOffset=offset;generation++;data=null;render();refresh();}
 String pageFilter(){switch(tab){case "Pedidos":return "all";case "Solicitudes":return "requests";case "Pendientes":return "pending";case "Cocina":return "kitchen";case "Despachados":return "dispatched";case "Reimpresión":return "reprint";case "Asignar":return "assign";case "Entregas":return "deliveries";case "Cotizar":case "Domicilios":return "quote";case "Activos":return "active";case "Finalizados":return "finished";default:return "none";}}
 int navDestination(String t){return t.equals("Inbox")?5:t.equals("Inicio")?1:t.equals("Caja")?3:Arrays.asList("Ajustes","Productos","Negocio","Personal","Domicilios","Notificaciones Inbox","WhatsApp").contains(t)?4:2;}
 void go(String t){tab=t;navigating=true;navigation.setSelectedItemId(navDestination(t));navigating=false;scroll.scrollTo(0,0);reloadPage(0);}
 Runnable poll=new Runnable(){public void run(){if(active){if(installerPage==null&&!manualConnection&&!token.isEmpty()&&(!dashboardAuthenticated||!tab.equals("Caja"))&&(!orderScreen()||android.os.SystemClock.uptimeMillis()-lastScrollTouch>900))refresh();timer.postDelayed(this,4000);}}};protected void onResume(){super.onResume();active=true;androidx.core.content.ContextCompat.registerReceiver(this,inboxEvents,new android.content.IntentFilter("com.tars.pos.INBOX_CHANGED"),androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED);timer.removeCallbacks(poll);timer.post(poll);}protected void onPause(){unregisterReceiver(inboxEvents);active=false;timer.removeCallbacks(poll);super.onPause();}
 @Override public void onBackPressed(){if(installerPage!=null){installerPage.back.run();return;}if(manualConnection){manualConnection=false;hostField.setText(serverHost);key.setText("");refresh();return;}if(!tab.equals("Inicio")){go("Inicio");}else super.onBackPressed();}
 String money(long n){return "$"+String.format(new Locale("es","CO"),"%,d",n);} String elapsed(long t){if(t<=0)return "Hora desconocida";long m=Math.max(0,(System.currentTimeMillis()-t)/60000);if(m==0)return "Hace menos de 1 min";if(m<60)return "Hace "+m+" min";if(m<1440)return "Hace "+m/60+" h "+m%60+" min";return "Hace "+m/1440+" d";} String date(long n){if(n<=0)return "—";SimpleDateFormat f=new SimpleDateFormat("dd/MM/yyyy HH:mm",new Locale("es","CO"));f.setTimeZone(TimeZone.getTimeZone("America/Bogota"));return f.format(new Date(n));}
 private long sessionEpoch;
 static final class ApiSession {
  final String host, key, pin;
  final boolean test;
  final long epoch;
  ApiSession(String host, String key, String pin, boolean test, long epoch) {
   this.pin=pin;this.host=host; this.key=key; this.test=test; this.epoch=epoch;
  }
 }
 ApiSession apiSession(){return new ApiSession(serverHost,token,serverPin,test,sessionEpoch);}
 boolean current(ApiSession session){return session.epoch==sessionEpoch&&!isFinishing()&&!isDestroyed();}
 private boolean commercialServer(){return data!=null&&"commercial".equals(data.optString("deployment"));}
 JSONObject request(String endpoint,JSONObject payload,ApiSession session)throws Exception{
  return request(endpoint,payload,session,"",null);
 }
 JSONObject request(String endpoint,JSONObject payload,ApiSession session,String params,JSONObject cached)throws Exception{
  ServerEndpoint target=ServerEndpoint.parse(session.host,session.pin);
  if(target==null||!session.key.matches("[a-f0-9]{64}"))throw new IOException("Configuración de acceso inválida");
  HttpURLConnection c=target.transport(session.key).open(endpoint,session.test,params);
  try{
   c.setInstanceFollowRedirects(false);
   c.setConnectTimeout(5000);
   c.setReadTimeout(payload==null?10000:45000);
   c.setRequestProperty("Authorization","Bearer "+session.key);
   if(cached!=null&&!cached.optString("_etag").isEmpty())c.setRequestProperty("If-None-Match",cached.optString("_etag"));
   if(payload!=null){
    byte[] bytes=payload.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8);
    c.setRequestMethod("POST");c.setDoOutput(true);c.setFixedLengthStreamingMode(bytes.length);
    c.setRequestProperty("Content-Type","application/json");
    try(OutputStream out=c.getOutputStream()){out.write(bytes);}
   }
   int code=c.getResponseCode();
   if(code==304&&cached!=null)return cached;
   InputStream input=code>=200&&code<300?c.getInputStream():c.getErrorStream();
   if(input==null)throw new IOException("HTTP "+code);
   ByteArrayOutputStream out=new ByteArrayOutputStream();
   try(InputStream in=input){
    byte[] buf=new byte[4096];int n;
    while((n=in.read(buf))!=-1){
     if(out.size()+n>4*1024*1024)throw new IOException("Respuesta demasiado extensa");
     out.write(buf,0,n);
    }
   }
   JSONObject result=new JSONObject(out.toString("UTF-8"));
   if(code<200||code>=300)throw new IOException(result.optString("error","HTTP "+code));
   if(endpoint.equals("dashboard")){
    String tag=c.getHeaderField("ETag");
    if(tag!=null)result.put("_etag",tag);
   }
   return result;
  }finally{c.disconnect();}
 }
 // Compare actual data, not the timestamp generated for each API response.
 static boolean sameJson(Object a,Object b,boolean root){
  if(a==b)return true;
  if(a==null||b==null)return false;
  if(a instanceof JSONObject && b instanceof JSONObject){
   JSONObject x=(JSONObject)a,y=(JSONObject)b;
   Iterator<String> keys=x.keys();
   while(keys.hasNext()){String k=keys.next();if(root&&(k.equals("updated")||k.equals("online")||k.equals("_etag")))continue;if(!y.has(k)||!sameJson(x.opt(k),y.opt(k),false))return false;}
   keys=y.keys();while(keys.hasNext()){String k=keys.next();if(root&&(k.equals("updated")||k.equals("online")||k.equals("_etag")))continue;if(!x.has(k))return false;}return true;
  }
  if(a instanceof JSONArray && b instanceof JSONArray){JSONArray x=(JSONArray)a,y=(JSONArray)b;if(x.length()!=y.length())return false;for(int i=0;i<x.length();i++)if(!sameJson(x.opt(i),y.opt(i),false))return false;return true;}
  return a.equals(b);
 }
 void updateAges(){for(Runnable update:ageUpdates)update.run();}
 void setTextIfChanged(TextView view,String value){if(!value.contentEquals(view.getText()))view.setText(value);}
 void refresh(){if(busy||manualConnection||token.isEmpty())return;busy=true;final ApiSession session=apiSession();final long gen=generation;final String params="&view=history&filter="+pageFilter()+"&offset="+pageOffset+"&limit="+PAGE_SIZE+"&day="+(reportDay.isEmpty()?dayKey(System.currentTimeMillis()):reportDay);final JSONObject cached=data;final String screen=tab;new Thread(()->{try{JSONObject j=request("dashboard",null,session,params,cached);final boolean changed=!sameScreen(cached,j,screen);runOnUiThread(()->{busy=false;if(!current(session)||gen!=generation){if(current(session))refresh();return;}if(!j.optBoolean("pilot")||!j.has("stateCounts")||j.optInt("schema")!=2){data=null;dashboardAuthenticated=false;updateHeaderIndicators();setLoginVisible(true);status.setText("Servidor no es piloto compatible");render();return;}boolean first=data==null;if(!first&&changed&&orderScreen()&&android.os.SystemClock.uptimeMillis()-lastScrollTouch<=900){setTextIfChanged(status,"● Piloto conectado · actualizando al detener el desplazamiento");return;}data=j;dashboardAuthenticated=true;updateHeaderIndicators();setTextIfChanged(status,"commercial".equals(j.optString("deployment"))?(j.optBoolean("online")?"● WhatsApp conectado":"● Servidor conectado"):"● Piloto conectado · WhatsApp simulado");storeAccess(session);if(login.getVisibility()!=View.GONE)setLoginVisible(false);if(first||changed&&!tab.equals("Caja")&&!tab.equals("Inbox"))render();else updateAges();if(pendingInboxIntent!=null){Intent next=pendingInboxIntent;pendingInboxIntent=null;handleInboxIntent(next);}});}catch(Exception e){runOnUiThread(()->{busy=false;if(!current(session)||gen!=generation){if(current(session))refresh();return;}boolean hadData=data!=null;data=null;dashboardAuthenticated=false;updateHeaderIndicators();setLoginVisible(true);setTextIfChanged(status,"Sin conexión: "+e.getMessage());if(hadData)render();});}}).start();}
 JSONObject obj(Object... pairs){JSONObject j=new JSONObject();try{for(int i=0;i<pairs.length;i+=2)j.put((String)pairs[i],pairs[i+1]);}catch(JSONException e){throw new IllegalArgumentException(e);}return j;}

 // The server remains authoritative; the catalogue editor receives only confirmed results.
 interface CatalogResult { void accept(boolean ok); }
 void catalogAction(JSONObject payload,ApiSession expected,CatalogResult done){
  if(!current(expected)||!dashboardAuthenticated||data==null||!data.has("catalogRevision")||data.optLong("catalogRevision")!=payload.optLong("revision")||busy){
   Toast.makeText(this,"Actualiza el catálogo antes de continuar",Toast.LENGTH_SHORT).show();done.accept(false);return;
  }
  busy=true;status.setText("Procesando operación…");
  new Thread(()->{try{
   JSONObject result=request("action",payload,expected);
   if(result.optString("message").isEmpty())throw new IOException(result.optString("error","Operación sin confirmar"));
   runOnUiThread(()->{busy=false;if(!current(expected)){done.accept(false);return;}done.accept(true);refresh();});
  }catch(Exception e){runOnUiThread(()->{busy=false;if(!current(expected)){done.accept(false);return;}done.accept(false);new MaterialAlertDialogBuilder(this).setTitle("No se confirmó la operación").setMessage(e.getMessage()+". Comprueba el estado antes de repetir.").setPositiveButton("Aceptar",null).show();refresh();});}}).start();
 }
 void action(JSONObject a){if(busy){Toast.makeText(this,"Actualizando; intenta nuevamente",Toast.LENGTH_SHORT).show();return;}busy=true;final ApiSession session=apiSession();status.setText("Procesando operación…");new Thread(()->{try{JSONObject r=request("action",a,session);runOnUiThread(()->{busy=false;if(!current(session))return;new MaterialAlertDialogBuilder(this).setMessage(r.optString("message")).setPositiveButton("Aceptar",null).show();refresh();});}catch(Exception e){runOnUiThread(()->{busy=false;if(!current(session))return;new MaterialAlertDialogBuilder(this).setTitle("No se confirmó la operación").setMessage(e.getMessage()+". Comprueba el estado antes de repetir.").setPositiveButton("Aceptar",null).show();refresh();});}}).start();}
 String stateKey(JSONObject o){return o.optString("stage").equals("confirmed")?o.optString("fulfillment"):o.optString("stage");} JSONObject orderAction(JSONObject o,String a,Object value){return obj("action",a,"id",o.optString("id"),"expected",stateKey(o),"revision",o.optLong("stateRevision",0),"value",value);} void confirm(String title,String msg,Runnable r){final ApiSession session=apiSession();new MaterialAlertDialogBuilder(this).setTitle(title).setMessage(msg).setNegativeButton("Volver",null).setPositiveButton("Confirmar",(d,w)->{if(current(session))r.run();}).show();}
 JSONArray arr(String k){JSONArray a=data==null?null:data.optJSONArray(k);return a==null?new JSONArray():a;} boolean isConfirmed(JSONObject o){return "confirmed".equals(o.optString("stage"));} boolean pending(JSONObject o){return !isConfirmed(o)&&!"cancelled".equals(o.optString("stage"));} boolean isActive(JSONObject o){return isConfirmed(o)&&!"delivered".equals(stateKey(o));} String pay(JSONObject o){switch(o.optString("payment")){case "cash":if(o.optString("source").equals("pos"))return "Efectivo · recibido";return "Efectivo · "+("delivered".equals(stateKey(o))?"entregado":"por recaudar");case "mixed":if(o.isNull("transferAmount"))return "Mixto · monto por definir";return "Mixto · "+money(o.optLong("transferAmount"))+" transferencia · "+money(o.optLong("cashAmount"))+" efectivo"+(o.optLong("cashPending")>0?" · por recaudar "+money(o.optLong("cashPending")):"");case "transfer":return "Transferencia · "+(o.optBoolean("verified")?"verificada":"sin verificar");default:return "Pago por definir";}}
 LinearLayout cardInto(LinearLayout parent,int color,LinearLayout.LayoutParams p,Runnable action){MaterialCardView card=new MaterialCardView(this);card.setRadius(dp(TarsDesign.CARD_RADIUS));card.setCardElevation(dp(0));card.setCardBackgroundColor(color);card.setStrokeWidth(dp(1));card.setStrokeColor(TarsDesign.OUTLINE);LinearLayout content=vertical();content.setPadding(dp(16),dp(14),dp(16),dp(14));card.addView(content,new android.widget.FrameLayout.LayoutParams(-1,-2));parent.addView(card,p);if(action!=null){card.setClickable(true);card.setFocusable(true);card.setRippleColor(ColorStateList.valueOf(TarsDesign.RIPPLE));card.setOnClickListener(v->action.run());}return content;}
 LinearLayout tile(String title,String detail,int color,Runnable r){LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.bottomMargin=dp(10);LinearLayout c=cardInto(body,(color==GREEN||color==PALE)?GOLD:WHITE,p,r);c.addView(text(title,17,(color==GREEN||color==PALE)?DARK:INK,true));if(!detail.isEmpty())c.addView(text(detail,14,(color==GREEN||color==PALE)?DARK:MUTED,false));return c;}
 int symbol(String target){switch(target){case "Cocina":return R.drawable.ic_kitchen;case "Ventas":return R.drawable.ic_sales;case "Domicilios":case "Asignar":case "Entregas":return R.drawable.ic_delivery;case "Reimpresión":return R.drawable.ic_print;case "Negocio":return R.drawable.ic_store;case "Personal":return R.drawable.ic_people;case "Ajustes":return R.drawable.ic_settings;default:return R.drawable.ic_orders;}}
 ImageView glyph(int res,int color){ImageView v=new ImageView(this);v.setImageResource(res);v.setColorFilter(color);v.setScaleType(ImageView.ScaleType.CENTER_INSIDE);return v;}
 void dashboard(String[] titles,String[] details,String[] targets){
  for(int i=0;i<titles.length;i+=2){
   LinearLayout row=new LinearLayout(this);
   for(int j=i;j<Math.min(i+2,titles.length);j++){
    final String target=targets[j];
    LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-2,1);p.setMargins(0,0,dp(j%2==0?8:0),dp(8));
    LinearLayout c=cardInto(row,PANEL,p,()->go(target));c.setMinimumHeight(dp(88));c.setPadding(dp(12),dp(12),dp(12),dp(12));
    ImageView icon=glyph(symbol(target),PALE);icon.setBackground(bg(TarsDesign.ACCENT_SURFACE,12));icon.setPadding(dp(8),dp(8),dp(8),dp(8));
    c.addView(icon,new LinearLayout.LayoutParams(dp(34),dp(34)));
    c.addView(text(titles[j],14,INK,true));c.addView(text(details[j],12,MUTED,false));
   }
   body.addView(row,new LinearLayout.LayoutParams(-1,-2));
  }
 }
 void businessServiceCard(){
 JSONObject service=data.optJSONObject("businessService");
 if(service==null){tile("Disponibilidad","Requiere el servidor actualizado",PANEL,null);return;}
 final boolean open=service.optBoolean("open",true);final String message=service.optString("message");
 tile(open?"● En servicio":"● Fuera de servicio",open?"Aceptando pedidos nuevos":"Nuevos pedidos reales suspendidos",PANEL,null);
 tile("Mensaje de cierre",message,PANEL,null);
 if(test){tile("Control de administrador","Cambia a simulación real para probar el cierre",PANEL,null);return;}
 button(body,open?"Cerrar negocio":"Abrir negocio",()->confirm(open?"Cerrar negocio":"Abrir negocio",open?"Se suspenden los pedidos nuevos. Se conservan los existentes.":"Se permite recibir nuevos pedidos.",()->action(obj("action","businessService","open",!open,"message",message))));
 button(body,"Editar mensaje automático",()->{
 final EditText edit=new TextInputEditText(this);edit.setInputType(131073);edit.setSingleLine(false);edit.setMinLines(4);edit.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(1000)});edit.setText(message);
 LinearLayout content=vertical();content.setPadding(dp(20),dp(8),dp(20),dp(8));content.addView(field("Mensaje al cliente",edit));
 androidx.appcompat.app.AlertDialog dialog=new MaterialAlertDialogBuilder(this).setTitle("Mensaje de cierre").setView(content).setNegativeButton("Cancelar",null).setPositiveButton("Guardar",null).create();
 dialog.setOnShowListener(d->dialog.getButton(-1).setOnClickListener(v->{String value=edit.getText().toString().trim();if(value.isEmpty()){edit.setError("Escribe un mensaje");return;}if(busy){Toast.makeText(this,"Actualizando; intenta nuevamente",Toast.LENGTH_SHORT).show();return;}JSONObject current=data==null?null:data.optJSONObject("businessService");if(current==null||test||current.optBoolean("open",true)!=open){Toast.makeText(this,"El estado cambió; vuelve a abrir el editor",Toast.LENGTH_LONG).show();dialog.dismiss();return;}dialog.dismiss();action(obj("action","businessService","open",open,"message",value));}));dialog.show();
 });
 }
 void homeStatus(LinearLayout parent,String label,boolean online,int icon){LinearLayout row=new LinearLayout(this);row.setGravity(Gravity.CENTER_VERTICAL);int tint=online?0xffA7DCC1:MUTED;row.addView(glyph(icon,tint),new LinearLayout.LayoutParams(dp(32),dp(32)));LinearLayout labels=vertical();labels.setPadding(dp(14),0,0,0);labels.addView(text(label,17,INK,true));labels.addView(text(online?"Conectado":"Desconectado",13,MUTED,false));row.addView(labels,new LinearLayout.LayoutParams(0,-2,1));TextView dot=text("●",14,tint,true);row.addView(dot);parent.addView(row);}
 ImageView headerIndicator(LinearLayout parent,int icon,String label,Runnable click){ImageView v=glyph(icon,MUTED);v.setContentDescription(label);v.setPadding(dp(10),dp(10),dp(10),dp(10));v.setScaleType(ImageView.ScaleType.FIT_CENTER);v.setOnClickListener(x->click.run());parent.addView(v,new LinearLayout.LayoutParams(dp(48),dp(48)));return v;}
 int serviceTint(boolean whatsapp){if(!dashboardAuthenticated||data==null)return 0xffF07880;if(!whatsapp)return TarsDesign.MINT;if(test||!commercialServer())return 0xffF2B66D;if(data.optBoolean("online"))return TarsDesign.MINT;return 0xffF2B66D;}
 void showHeaderStatus(boolean whatsapp){int tint=serviceTint(whatsapp);new MaterialAlertDialogBuilder(this).setTitle(whatsapp?"WhatsApp":"Servidor").setMessage(tint==TarsDesign.MINT?"Operativo":tint==0xffF07880?"Fuera de servicio":"Pausado, simulado o no disponible").setPositiveButton("Cerrar",null).show();}
 void updateHeaderIndicators(){if(headerMode==null)return;boolean real=!test&&commercialServer();headerServer.setColorFilter(serviceTint(false));headerWhatsApp.setColorFilter(serviceTint(true));headerMode.setImageResource(real?R.drawable.ic_real_mode:R.drawable.ic_lab_mode);headerMode.setColorFilter(real?TarsDesign.MINT:PALE);headerMode.setContentDescription(real?"Modo real":"Modo de pruebas");}
 LinearLayout settingsGroup(String label){TextView title=text(label,13,MUTED,true);LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.topMargin=dp(12);lp.bottomMargin=dp(6);body.addView(title,lp);LinearLayout c=cardInto(body,PANEL,new LinearLayout.LayoutParams(-1,-2),null);c.setPadding(dp(14),dp(2),dp(14),dp(2));return c;}
 void settingsRow(LinearLayout group,int icon,String label,Runnable click){if(group.getChildCount()>0){View line=new View(this);line.setBackgroundColor(TarsDesign.OUTLINE);group.addView(line,new LinearLayout.LayoutParams(-1,dp(1)));}LinearLayout row=new LinearLayout(this);row.setGravity(Gravity.CENTER_VERTICAL);row.setMinimumHeight(dp(52));row.setPadding(0,dp(8),0,dp(8));row.addView(glyph(icon,PALE),new LinearLayout.LayoutParams(dp(24),dp(24)));TextView name=text(label,15,INK,true);name.setPadding(dp(12),0,dp(8),0);row.addView(name,new LinearLayout.LayoutParams(0,-2,1));row.addView(text("›",24,MUTED,false));row.setOnClickListener(v->click.run());group.addView(row,new LinearLayout.LayoutParams(-1,-2));}
 void homeLine(LinearLayout parent,int color){View line=new View(this);line.setBackgroundColor(color);LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,dp(1));p.setMargins(0,dp(9),0,dp(9));parent.addView(line,p);}
 // Dashboard keeps metric views alive between polls. Structural changes still use render().
 TextView homeSales,homeWhatsAppSales,homePhysicalSales,homeSalesCount,homeWhatsAppLabel,homeWhatsAppDot;
 ImageView homeWhatsAppIcon;
 final TextView[] homeCounts=new TextView[3];
 final String[] homeStates={"pending","preparing","dispatched"};
 void clearHomeViews(){homeSales=homeWhatsAppSales=homePhysicalSales=homeSalesCount=homeWhatsAppLabel=homeWhatsAppDot=null;homeWhatsAppIcon=null;Arrays.fill(homeCounts,null);}
 boolean sameHomeStructure(JSONObject before,JSONObject after){
  if(before==null||after==null||homeSales==null)return false;
  for(String k:new String[]{"businessName","deployment","mode","businessService"})if(!sameJson(before.opt(k),after.opt(k),false))return false;
  return true;
 }
 void updateHomeMetrics(){
  if(homeSales==null||data==null)return;
  setTextIfChanged(homeSales,money(data.optLong("sales")));
  setTextIfChanged(homeWhatsAppSales,money(data.optLong("whatsappSales")));
  setTextIfChanged(homePhysicalSales,money(data.optLong("posSales")));
  setTextIfChanged(homeSalesCount,String.valueOf(data.optInt("salesCount")));updateHeaderIndicators();
  for(int i=0;i<homeStates.length;i++)setTextIfChanged(homeCounts[i],String.valueOf(count(homeStates[i])));
 }
 TextView amount(String value,int size,int color){
  TextView t=text(value,size,color,true);t.setSingleLine(true);
  androidx.core.widget.TextViewCompat.setAutoSizeTextTypeUniformWithConfiguration(t,12,size,1,android.util.TypedValue.COMPLEX_UNIT_SP);
  return t;
 }
 void home(){
  if(test)addLocalNetworkCard(body,true);
  JSONObject service=data.optJSONObject("businessService");if(service!=null&&!service.optBoolean("open",true))tile("Fuera de servicio","Nuevos pedidos reales suspendidos",PANEL,()->go("Negocio"));
  LinearLayout hero=cardInto(body,PANEL,new LinearLayout.LayoutParams(-1,-2),null);hero.setPadding(dp(16),dp(14),dp(16),dp(14));
  LinearLayout top=new LinearLayout(this);top.setGravity(Gravity.CENTER_VERTICAL);LinearLayout pill=new LinearLayout(this);pill.setGravity(Gravity.CENTER_VERTICAL);pill.setBackground(bg(TarsDesign.ACCENT_SURFACE,24));pill.setPadding(dp(12),dp(5),dp(6),dp(5));pill.addView(text("Ventas de hoy",14,PALE,true));homeSalesCount=text("",14,DARK,true);homeSalesCount.setGravity(Gravity.CENTER);homeSalesCount.setBackground(bg(PALE,20));homeSalesCount.setPadding(dp(9),dp(3),dp(9),dp(3));LinearLayout.LayoutParams countPosition=new LinearLayout.LayoutParams(-2,-2);countPosition.leftMargin=dp(8);pill.addView(homeSalesCount,countPosition);top.addView(pill);top.addView(new View(this),new LinearLayout.LayoutParams(0,1,1));ImageView chart=glyph(R.drawable.ic_sales,PALE);chart.setBackground(bg(TarsDesign.ACCENT_SURFACE,14));chart.setPadding(dp(12),dp(12),dp(12),dp(12));chart.setContentDescription("Ver ventas");chart.setOnClickListener(v->go("Ventas"));top.addView(chart,new LinearLayout.LayoutParams(dp(48),dp(48)));hero.addView(top);
  homeSales=amount("",36,INK);hero.addView(homeSales,new LinearLayout.LayoutParams(-1,dp(54)));homeLine(hero,TarsDesign.OUTLINE);
  LinearLayout split=new LinearLayout(this);for(int i=0;i<2;i++){LinearLayout c=vertical();c.setGravity(Gravity.CENTER);TextView label=text(i==0?"WhatsApp":"Punto físico",13,MUTED,true);label.setGravity(Gravity.CENTER);c.addView(label,new LinearLayout.LayoutParams(-1,-2));TextView metric=amount("",25,i==0?TarsDesign.MINT:PALE);metric.setGravity(Gravity.CENTER);c.addView(metric,new LinearLayout.LayoutParams(-1,dp(42)));if(i==0)homeWhatsAppSales=metric;else homePhysicalSales=metric;split.addView(c,new LinearLayout.LayoutParams(0,-2,1));}hero.addView(split);
  MaterialButton sale=new MaterialButton(this);sale.setText("Nueva venta");sale.setTextColor(DARK);sale.setBackgroundTintList(android.content.res.ColorStateList.valueOf(PALE));sale.setCornerRadius(dp(16));sale.setIconResource(R.drawable.ic_add);sale.setIconTint(android.content.res.ColorStateList.valueOf(DARK));sale.setAllCaps(false);sale.setMinHeight(dp(48));sale.setOnClickListener(v->go("Caja"));LinearLayout.LayoutParams salePosition=new LinearLayout.LayoutParams(-2,-2);salePosition.gravity=Gravity.CENTER_HORIZONTAL;salePosition.topMargin=dp(6);hero.addView(sale,salePosition);
  section("Operación");LinearLayout counts=new LinearLayout(this);String[] names={"Pendientes","Preparando","Despachados"},targets={"Pendientes","Cocina","Despachados"};int[] icons={R.drawable.ic_orders,R.drawable.ic_kitchen,R.drawable.ic_delivery};
  for(int i=0;i<3;i++){final String dest=targets[i];LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-2,1);p.rightMargin=dp(i==2?0:8);LinearLayout c=cardInto(counts,PANEL,p,()->go(dest));c.setPadding(dp(4),dp(12),dp(4),dp(12));c.setGravity(Gravity.CENTER);c.addView(glyph(icons[i],PALE),new LinearLayout.LayoutParams(dp(24),dp(24)));TextView number=amount("",27,INK);number.setGravity(Gravity.CENTER);homeCounts[i]=number;c.addView(number,new LinearLayout.LayoutParams(-1,dp(38)));TextView label=text(names[i],11,MUTED,true);label.setGravity(Gravity.CENTER);label.setMaxLines(2);c.addView(label,new LinearLayout.LayoutParams(-1,-2));}body.addView(counts);
  JSONArray recent=arr("recentOrders");if(recent.length()>0){
   section("Nuevos pedidos");
   for(int i=0;i<Math.min(3,recent.length());i++){JSONObject o=recent.optJSONObject(i);if(o!=null)homeOrder(o);}
  }updateHomeMetrics();
 }
 void homeOrder(JSONObject o){
  LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.bottomMargin=dp(10);LinearLayout c=cardInto(body,PANEL,p,()->details(o));
  LinearLayout top=new LinearLayout(this);top.setGravity(Gravity.CENTER_VERTICAL);
  TextView id=text("Pedido #"+o.optString("id"),16,INK,true);top.addView(id,new LinearLayout.LayoutParams(0,-2,1));
  TextView total=amount(money(o.optLong("total")),22,INK);total.setGravity(Gravity.END|Gravity.CENTER_VERTICAL);top.addView(total,new LinearLayout.LayoutParams(0,dp(34),1));c.addView(top);
  LinearLayout meta=new LinearLayout(this);meta.setGravity(Gravity.CENTER_VERTICAL);
  int tint=stateColor(stateKey(o));TextView state=text(o.optString("status"),12,tint,true);state.setBackground(bg((tint&0x00ffffff)|0x22000000,14));state.setPadding(dp(9),dp(4),dp(9),dp(4));meta.addView(state);meta.addView(new View(this),new LinearLayout.LayoutParams(0,1,1));TextView age=text("",12,MUTED,false);meta.addView(age);c.addView(meta);
  Runnable update=()->setTextIfChanged(age,elapsed(o.optLong("createdAt")));ageUpdates.add(update);update.run();
  c.addView(text(o.optString("name","Cliente")+" · "+("pos".equals(o.optString("source"))?"Punto físico":"WhatsApp"),14,MUTED,false));
  LinearLayout bottom=new LinearLayout(this);bottom.setGravity(Gravity.CENTER_VERTICAL);TextView summary=text(items(o).trim().replace("\n"," · "),14,INK,false);summary.setMaxLines(2);summary.setEllipsize(android.text.TextUtils.TruncateAt.END);bottom.addView(summary,new LinearLayout.LayoutParams(0,-2,1));bottom.addView(text("›",24,PALE,true));c.addView(bottom);
 }
 void orderOptions(){String[] labels={"Cocina","Domicilios","Reimprimir factura","Asignar domiciliario","Mis entregas"},targets={"Cocina","Domicilios","Reimpresión","Asignar","Entregas"};new MaterialAlertDialogBuilder(this).setTitle("Más opciones de pedidos").setItems(labels,(d,w)->go(targets[w])).setNegativeButton("Cerrar",null).show();}
 void menu(String title,String detail,String target){tile(title,detail,PANEL,()->go(target));} int count(String s){JSONObject counts=data==null?null:data.optJSONObject("stateCounts");return counts==null?0:counts.optInt(s);}
 void catalogScreen(){
  if(productCatalog!=null&&data.has("catalogRevision")){productCatalog.show();return;}
  if(!data.has("catalogRevision")){tile("Catálogo no editable","Actualiza el servidor.",PANEL,null);return;}
  tile("Catálogo compartido","Los cambios afectan Caja y WhatsApp en ambos dispositivos. Los pedidos anteriores conservan precios.",PANEL,null);
  button(body,"Añadir producto",()->catalogEdit(-1,null));JSONArray products=arr("products");int count=0;
  for(int i=0;i<products.length();i++){final int index=i;JSONObject p=products.optJSONObject(i);if(!p.optBoolean("active",true))continue;count++;LinearLayout card=tile(p.optString("name"),money(p.optLong("price")),PANEL,null);button(card,"Editar",()->catalogEdit(index,p));button(card,"Eliminar",()->{long revision=data.optLong("catalogRevision");confirm("Retirar "+p.optString("name"),"Desaparece del catálogo nuevo, no del historial.",()->action(obj("action","catalog","operation","delete","index",index,"revision",revision)));});}
  if(count==0)tile("Catálogo vacío","Añade tu primer producto.",PANEL,null);
 }
 void catalogEdit(int index,JSONObject p){
  final long revision=data.optLong("catalogRevision");LinearLayout content=vertical();content.setPadding(dp(16),dp(8),dp(16),dp(8));
  EditText n=assistedInput(content,"Nombre del producto",p==null?"":p.optString("name"),android.text.InputType.TYPE_CLASS_TEXT);
  EditText price=assistedInput(content,"Precio COP sin puntos",p==null?"":String.valueOf(p.optLong("price")),android.text.InputType.TYPE_CLASS_NUMBER);
  androidx.appcompat.app.AlertDialog dialog=new MaterialAlertDialogBuilder(this).setTitle(index<0?"Añadir producto":"Editar producto").setView(content).setNegativeButton("Cancelar",null).setPositiveButton("Guardar",null).create();
  dialog.setOnShowListener(v->dialog.getButton(-1).setOnClickListener(x->{long amount;try{amount=Long.parseLong(price.getText().toString());}catch(Exception e){price.setError("Precio entero requerido");return;}String label=n.getText().toString().trim();if(label.length()<2||amount<1||amount>10000000){price.setError("Revisa nombre y precio");return;}dialog.dismiss();action(obj("action","catalog","operation",index<0?"add":"edit","index",index,"revision",revision,"name",label,"price",amount));}));dialog.show();
 }
 void printerSettings(){
  if(data==null)return;String[] modes={"off","manual","automatic"};String[] labels={"Sin impresora","Impresión manual","Impresión automática"};
  new MaterialAlertDialogBuilder(this).setTitle("Modalidad de impresión").setSingleChoiceItems(labels,Arrays.asList(modes).indexOf(data.optString("printerMode")),(d,w)->{d.dismiss();confirm("Cambiar modalidad","No cambia los pedidos anteriores. Si hubo una impresión incierta, revisa la copia anterior antes de reemplazarla.",()->action(obj("action","printerMode","value",modes[w])));}).setNegativeButton("Cerrar",null).show();
 }
 InstallerPage installerPage;
 void showInstallerPage(InstallerPage page){installerPage=page;setContentView(page.screen);}
 void closeInstallerPage(){installerPage=null;setContentView(root);ViewCompat.requestApplyInsets(root);}
 void showBusinessSettings(){
  BusinessSettingsPage page=new BusinessSettingsPage(this);page.show();page.load();
 }
 void privateConnection(){
  PrivateConnectionPage page=new PrivateConnectionPage(this);page.show();
 }
 void storeAccess(ApiSession profile){
  android.content.SharedPreferences prefs=getPreferences(0);
  if(profile.host.equals(prefs.getString("pilotHost","127.0.0.1"))&&profile.pin.equals(prefs.getString("privatePin",""))&&
     profile.key.equals(ConnectionSecrets.read(prefs))&&prefs.contains("accessCipher"))return;
  try{ConnectionSecrets.write(prefs,profile.host,profile.pin,profile.key);}
  catch(Exception failure){setTextIfChanged(status,"Conexión activa · no se pudo guardar la clave en Android");}
 }
 void applyPrivate(ApiSession profile)throws Exception{
  ConnectionSecrets.write(getPreferences(0),profile.host,profile.pin,profile.key);
  if(!serverHost.equals(profile.host)||!serverPin.equals(profile.pin)||!token.equals(profile.key)){
   cart=new int[512];cashDraft="";transferDraft="";mixed=false;transfer=false;photo="";draftId=UUID.randomUUID().toString();
  }
  serverHost=profile.host;serverPin=profile.pin;token=profile.key;
  sessionEpoch++;generation++;pageOffset=0;data=null;
  hostField.setText(serverHost);key.setText("");dashboardAuthenticated=false;manualConnection=false;setLoginVisible(true);closeInstallerPage();go("Ajustes");
 }
 void serverControl(){
  if(token.isEmpty()){Toast.makeText(this,"Introduce primero la clave individual",Toast.LENGTH_LONG).show();return;}
  ServerControlPage page=new ServerControlPage(this);page.show();page.start();
 }

 static final int TERMUX_WIFI_PERMISSION=1907, TERMUX_REMOTE_PERMISSION=1908;
 void setupRemoteWifi(){
  if(!"127.0.0.1".equals(serverHost)||!dashboardAuthenticated){Toast.makeText(this,"Usa esta opción en el Android servidor conectado con 127.0.0.1.",Toast.LENGTH_LONG).show();return;}
  String ip=LocalNetworkCard.detectWifiIP(this);
  if(!PrivateWifiAddress.isPrivate(ip)){Toast.makeText(this,"Conecta el Android a una red Wi-Fi privada.",Toast.LENGTH_LONG).show();return;}
  confirm("Habilitar acceso remoto","Confirma que Central tiene la ruta privada preparada para "+ip+". Se valida HTTPS y se configura el conector privado; no se abren puertos WAN.",()->runWifiSetup(true));
 }
 void setupLocalWifi(){
  if(!"127.0.0.1".equals(serverHost)||!dashboardAuthenticated){
   Toast.makeText(this,"Esta opción se ejecuta en el Android servidor conectado con 127.0.0.1.",Toast.LENGTH_LONG).show();return;
  }
  final String ip=LocalNetworkCard.detectWifiIP(this);
  if(!PrivateWifiAddress.isPrivate(ip)){
   Toast.makeText(this,"Conecta el Android servidor a una sola red Wi-Fi privada.",Toast.LENGTH_LONG).show();return;
  }
  confirm("Habilitar acceso por Wi-Fi","Se habilitará HTTPS en "+ip+":8766 sin Cloudflare. Termux mostrará la URL, huella y clave del propietario. No se cambian el bot, Central ni el túnel existente.",()->runLocalWifi());
 }
 void runLocalWifi(){runWifiSetup(false);}
 void runWifiSetup(boolean remote){
  if(!"127.0.0.1".equals(serverHost)||!dashboardAuthenticated)return;
  String ip=LocalNetworkCard.detectWifiIP(this);
  if(!PrivateWifiAddress.isPrivate(ip)){Toast.makeText(this,"IP Wi-Fi no disponible.",Toast.LENGTH_LONG).show();return;}
  final String permission="com.termux.permission.RUN_COMMAND";
  if(androidx.core.content.ContextCompat.checkSelfPermission(this,permission)!=android.content.pm.PackageManager.PERMISSION_GRANTED){
   androidx.core.app.ActivityCompat.requestPermissions(this,new String[]{permission},remote?TERMUX_REMOTE_PERMISSION:TERMUX_WIFI_PERMISSION);return;
  }
  try{
   String script;
   try(java.io.InputStream in=getAssets().open("local-wifi-setup.sh");java.io.ByteArrayOutputStream buffer=new java.io.ByteArrayOutputStream()){
    byte[] bytes=new byte[4096];int n;while((n=in.read(bytes))!=-1){buffer.write(bytes,0,n);if(buffer.size()>65536)throw new java.io.IOException("Script demasiado grande");}
    script=buffer.toString("UTF-8");
   }
   if(remote){
    String remoteScript;
    try(java.io.InputStream in=getAssets().open("remote-wifi-setup.sh");java.io.ByteArrayOutputStream buffer=new java.io.ByteArrayOutputStream()){
     byte[] bytes=new byte[4096];int n;while((n=in.read(bytes))!=-1){buffer.write(bytes,0,n);if(buffer.size()>65536)throw new java.io.IOException("Script demasiado grande");}
     remoteScript=buffer.toString("UTF-8");
    }
    script="set -e\n(\n"+script+"\n)\n"+remoteScript;
   }
   Intent intent=new Intent("com.termux.RUN_COMMAND");
   intent.setClassName("com.termux","com.termux.app.RunCommandService");
   intent.putExtra("com.termux.RUN_COMMAND_PATH","/data/data/com.termux/files/usr/bin/bash");
   intent.putExtra("com.termux.RUN_COMMAND_ARGUMENTS",new String[]{"-c",script,"tars-wifi",ip,remote?"--remote":"--local"});
   intent.putExtra("com.termux.RUN_COMMAND_WORKDIR","/data/data/com.termux/files/home");
   intent.putExtra("com.termux.RUN_COMMAND_BACKGROUND",false);
   intent.putExtra("com.termux.RUN_COMMAND_SESSION_ACTION","0");
   if(startService(intent)==null)throw new IllegalStateException();
   Toast.makeText(this,"Configuración solicitada. Abre la sesión de Termux si no aparece automáticamente.",Toast.LENGTH_LONG).show();
  }catch(Exception unavailable){
   new com.google.android.material.dialog.MaterialAlertDialogBuilder(this).setTitle("Termux no aceptó la solicitud").setMessage("Verifica Termux instalado, permiso Run commands in Termux y allow-external-apps=true en termux.properties. Vuelve a pulsar Habilitar acceso por Wi-Fi.").setPositiveButton("Aceptar",null).show();
  }
 }
 static final int TERMUX_RUN_PERMISSION=1906;
 void recoverSupervisor(){
  final String permission="com.termux.permission.RUN_COMMAND";
  if(androidx.core.content.ContextCompat.checkSelfPermission(this,permission)!=android.content.pm.PackageManager.PERMISSION_GRANTED){
   androidx.core.app.ActivityCompat.requestPermissions(this,new String[]{permission},TERMUX_RUN_PERMISSION);return;
  }
  Intent intent=new Intent("com.termux.RUN_COMMAND");
  intent.setClassName("com.termux","com.termux.app.RunCommandService");
  intent.putExtra("com.termux.RUN_COMMAND_PATH","/data/data/com.termux/files/usr/bin/bash");
  intent.putExtra("com.termux.RUN_COMMAND_ARGUMENTS",new String[]{"/data/data/com.termux/files/home/.tars-pos-installer/recover-control.sh"});
  intent.putExtra("com.termux.RUN_COMMAND_BACKGROUND",true);
  try{
   if(startService(intent)==null)throw new IllegalStateException();
   Toast.makeText(this,"Recuperación solicitada. Consulta el estado del supervisor.",Toast.LENGTH_LONG).show();
  }catch(RuntimeException unavailable){
   Toast.makeText(this,"Termux no aceptó la solicitud. Revisa permisos y allow-external-apps.",Toast.LENGTH_LONG).show();
  }
 }
 void installerGuide(){new InstallGuidePage(this).show();}
 void render(){if(productCatalog!=null)productCatalog.update(scroll.getScrollY());if(saleFooter!=null)saleFooter.setVisibility(dashboardAuthenticated&&data!=null&&tab.equals("Caja")&&login.getVisibility()==View.GONE?View.VISIBLE:View.GONE);int y=scroll.getScrollY();ageUpdates.clear();clearHomeViews();body.setPadding(dp(16),tab.equals("Inicio")?dp(16):0,dp(16),dp(14));body.removeAllViews();updateHeaderIndicators();commerceTitle.setText(data==null?"TARS POS":data.optString("businessName","TARS POS"));if(data==null){if(tab.equals("Ajustes")&&!token.isEmpty()){section("Ajustes");tile("Configuración técnica","Instalación, conectividad y mantenimiento",PANEL,this::technicalSettings);return;}tile(token.isEmpty()||login.getVisibility()==View.VISIBLE?"Conectar TARS POS":"Cargando información…",token.isEmpty()||login.getVisibility()==View.VISIBLE?"Instala el servidor e introduce su clave individual.":"Consultando el servidor.",PANEL,null);return;}if(!tab.equals("Inicio")&&!tab.equals("Caja"))section(tab);switch(tab){case "Inbox":renderInboxList(new JSONArray());String pendingTarget=requestedInboxTarget;requestedInboxTarget=null;openInbox(pendingTarget);break;case "Notificaciones Inbox":button(body,"Alertas de emergencia",()->emergencyPanel());button(body,"Estado de notificaciones",()->new android.app.AlertDialog.Builder(this).setTitle("Diagnóstico Inbox").setMessage(getSharedPreferences("inbox_diagnostic",0).getString("status","Servicio todavía no iniciado")).setPositiveButton("Cerrar",null).show());button(body,"Activar notificaciones",()->{if(android.os.Build.VERSION.SDK_INT>=33&&checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=android.content.pm.PackageManager.PERMISSION_GRANTED){requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},82);return;}startInboxService();});button(body,"Desactivar notificaciones",()->{getSharedPreferences("inbox_lifecycle",0).edit().putBoolean("enabled",false).commit();stopService(new Intent(this,InboxService.class));});button(body,"Probar notificación",()->{android.app.NotificationManager nm=getSystemService(android.app.NotificationManager.class);if(android.os.Build.VERSION.SDK_INT>=26)nm.createNotificationChannel(new android.app.NotificationChannel("inbox_messages","Atención humana",android.app.NotificationManager.IMPORTANCE_HIGH));if(!androidx.core.app.NotificationManagerCompat.from(this).areNotificationsEnabled()){Toast.makeText(this,"Android bloquea las notificaciones",Toast.LENGTH_LONG).show();return;}android.app.Notification.Builder nb=android.os.Build.VERSION.SDK_INT>=26?new android.app.Notification.Builder(this,"inbox_messages"):new android.app.Notification.Builder(this);nm.notify(712,nb.setSmallIcon(android.R.drawable.stat_notify_chat).setContentTitle("TARS Inbox · Diagnóstico").setContentText("Prueba local sin servidor").setAutoCancel(true).build());Toast.makeText(this,"Notificación de prueba solicitada",Toast.LENGTH_LONG).show();});break;case "Caja":cashier();break;case "Inicio":home();break;
 case "Ventas":report();break;
 case "Domicilios":tile("Cotización",data.optString("mode"),PANEL,null);button(body,"Automático (Geoapify)",()->global("Cambiar modo de todos los clientes",obj("action","mode","value","auto")));button(body,"Manual",()->global("Cambiar modo de todos los clientes",obj("action","mode","value","manual")));list("Cotizar");break;
 case "Productos":catalogScreen();break;case "Negocio":businessServiceCard();tile(data.optString("businessName","TARS POS"),data.optString("address")+"\nAtención: "+(data.optBoolean("enabled")?"activa":"inactiva"),PANEL,null);button(body,data.optBoolean("enabled")?"Desactivar atención":"Activar atención",()->global("Esto afecta la atención real de WhatsApp",obj("action","enabled","value",!data.optBoolean("enabled"))));for(int i=0;i<arr("products").length();i++){JSONObject p=arr("products").optJSONObject(i);if(!p.optBoolean("active",true))continue;tile(p.optString("name"),money(p.optLong("price")),PANEL,null);}break;
 case "WhatsApp":tile("Menú automático","Imagen y mensajes de atención",PANEL,()->openWhatsAppMenu());break;
 case "Ajustes":LinearLayout group=settingsGroup("Inteligencia y automatización");if(data.has("catalogRevision"))settingsRow(group,R.drawable.ic_sales,"TARS Intelligence",()->{IntelligenceSettingsPage p=new IntelligenceSettingsPage(this);p.show();p.load();});settingsRow(group,R.drawable.ic_nav_inbox,"WhatsApp",()->go("WhatsApp"));settingsRow(group,R.drawable.ic_nav_inbox,"Notificaciones Inbox",()->go("Notificaciones Inbox"));group=settingsGroup("Administración del negocio");if(data.has("catalogRevision")){settingsRow(group,R.drawable.ic_store,"Configuración del negocio",this::showBusinessSettings);settingsRow(group,R.drawable.ic_cart,"Productos",()->go("Productos"));}settingsRow(group,R.drawable.ic_nav_wallet,"Cuentas de cobro QR",()->paymentAccounts().showSettings());settingsRow(group,R.drawable.ic_store,"Disponibilidad del negocio",()->go("Negocio"));settingsRow(group,R.drawable.ic_people,"Personal y cargos",()->go("Personal"));settingsRow(group,R.drawable.ic_delivery,"Domicilios",()->go("Domicilios"));settingsRow(group,R.drawable.ic_sales,"Ventas",()->go("Ventas"));group=settingsGroup("Dispositivos y conectividad");if(data.has("printerMode"))settingsRow(group,R.drawable.ic_print,"Impresora",()->printerSettings());settingsRow(group,R.drawable.ic_server_status,"Configuración técnica",this::technicalSettings);group=settingsGroup("Sistema y entorno");settingsRow(group,R.drawable.ic_lab_mode,"Entorno de operación",()->new MaterialAlertDialogBuilder(this).setTitle("Entorno").setMessage(test?"Pruebas aisladas de ventas reales":commercialServer()?"Operaciones comerciales reales":"Simulación del entorno real").setPositiveButton("Cerrar",null).show());button(body,test?(commercialServer()?"Cambiar a modo real":"Cambiar a simulación real"):"Cambiar a pruebas",()->confirm("Cambiar entorno","Las acciones se limitarán a los pedidos del entorno seleccionado. En el servidor comercial los ajustes se modifican en modo real.",()->{if(busy||inboxBusy){Toast.makeText(this,"Espera la operación actual",Toast.LENGTH_SHORT).show();return;}test=!test;sessionEpoch++;generation++;cart=new int[512];cashDraft="";transferDraft="";mixed=false;transfer=false;photo="";draftId=UUID.randomUUID().toString();pageOffset=0;data=null;getPreferences(0).edit().putBoolean("test",test).apply();render();refresh();}));button(body,"Cambiar servidor o clave",()->{if(busy){Toast.makeText(this,"Espera la operación actual",Toast.LENGTH_SHORT).show();return;}manualConnection=true;dashboardAuthenticated=false;generation++;sessionEpoch++;data=null;setLoginVisible(true);hostField.requestFocus();});break;
 case "Personal":tile("Acceso piloto: administrador","Los cargos de abajo corresponden a WhatsApp. Cambios globales.",PANEL,null);button(body,"Agregar personal por JID",()->{EditText e=new EditText(this);e.setHint("573001234567@s.whatsapp.net");new MaterialAlertDialogBuilder(this).setTitle("Identificador exacto de WhatsApp").setView(e).setNegativeButton("Cancelar",null).setPositiveButton("Continuar",(d,w)->roles(e.getText().toString().trim())).show();});for(int i=0;i<arr("staff").length();i++){JSONObject s=arr("staff").optJSONObject(i);tile(s.optString("id"),s.optString("role"),PANEL,()->roles(s.optString("id")));}break;
 default:list(tab);break;}scroll.post(()->scroll.scrollTo(0,y));}
 void global(String title,JSONObject a){if(test&&commercialServer()){Toast.makeText(this,"Cambia a modo real para guardar este ajuste",Toast.LENGTH_LONG).show();return;}confirm(title,"Este ajuste afecta al negocio.",()->action(a));} void roles(String id){String[] labels={"Administrador","Cajero","Cocina","Domiciliario","Quitar acceso"},values={"admin","cajero","cocina","domiciliario","remove"};new MaterialAlertDialogBuilder(this).setTitle(id).setItems(labels,(d,w)->global("Modificar cargo",obj("action","staff","staff",id,"value",values[w]))).show();}
 void list(String kind){
 if(Arrays.asList("Pedidos","Solicitudes","Activos","Finalizados").contains(kind)){
  MaterialButton more=control("Más opciones de pedidos",this::orderOptions);more.setBackgroundTintList(ColorStateList.valueOf(PANEL));more.setTextColor(INK);LinearLayout.LayoutParams morePosition=new LinearLayout.LayoutParams(-1,dp(48));morePosition.bottomMargin=dp(10);body.addView(more,morePosition);
  HorizontalScrollView filterScroll=new HorizontalScrollView(this);filterScroll.setHorizontalScrollBarEnabled(false);filterScroll.setClipToPadding(false);
  LinearLayout filters=new LinearLayout(this);
  String[] labels=commercialServer()?new String[]{"Todos","Solicitudes","Activos","Finalizados"}:new String[]{"Todos","Activos","Finalizados"};
  for(String label:labels){final String target=label.equals("Todos")?"Pedidos":label;boolean selected=kind.equals(target);
   MaterialButton chip=control(label,()->{if(!kind.equals(target))go(target);});chip.setCornerRadius(dp(24));chip.setTextSize(13);chip.setPadding(dp(14),0,dp(14),0);chip.setMinimumWidth(0);chip.setMinWidth(0);
   chip.setBackgroundTintList(ColorStateList.valueOf(selected?PALE:PANEL));chip.setTextColor(selected?DARK:INK);chip.setSelected(selected);
   LinearLayout.LayoutParams fp=new LinearLayout.LayoutParams(-2,dp(48));fp.rightMargin=dp(8);filters.addView(chip,fp);
  }
  filterScroll.addView(filters,new android.widget.FrameLayout.LayoutParams(-2,-2));LinearLayout.LayoutParams filterPosition=new LinearLayout.LayoutParams(-1,-2);filterPosition.bottomMargin=dp(12);body.addView(filterScroll,filterPosition);
  if(kind.equals("Solicitudes"))body.addView(text("Solicitudes aún no registradas como venta. Pulsa para revisar en Inbox.",14,MUTED,false));
 }
 JSONArray a=arr("orders");for(int i=0;i<a.length();i++){JSONObject o=a.optJSONObject(i);if(o!=null){if(kind.equals("Solicitudes"))requestCard(o);else order(o,kind.equals("Cocina")?"Posición "+o.optInt("queuePosition")+" · ":"");}}
 int offset=data.optInt("offset"),matching=data.optInt("matching"),limit=data.optInt("limit",PAGE_SIZE);
 if(a.length()==0)tile("Sin pedidos","No hay registros en esta página",PANEL,null);
 tile("Registros",matching==0?"0":(a.length()==0?"Página vacía · "+matching+" registros":(offset+1)+"–"+(offset+a.length())+" de "+matching),PANEL,null);
 if(offset>0||!data.isNull("nextOffset")){LinearLayout pages=new LinearLayout(this);if(offset>0)nav(pages,"Anterior",()->reloadPage(Math.max(0,offset-limit)));if(!data.isNull("nextOffset"))nav(pages,"Siguiente",()->reloadPage(data.optInt("nextOffset")));body.addView(pages);}
 }

 void requestCard(JSONObject o){
  tile(o.optString("name","Cliente")+" · "+o.optString("status"),items(o)+money(o.optLong("total"))+"\nSolicitud WhatsApp · sin consecutivo definitivo",PANEL,()->openDraftInbox(o.optString("id")));
 }
 String requestedInboxTarget;
 void openDraftInbox(String draftId){
  final ApiSession session=apiSession();
  new Thread(()->{
   try{
    JSONArray rows=request("inbox",null,session).optJSONArray("conversations");String found=null;
    if(rows!=null)for(int i=0;i<rows.length();i++){JSONObject row=rows.optJSONObject(i);if(row==null)continue;JSONObject draft=row.optJSONObject("draftOrder");if(draft!=null&&draftId.equals(draft.optString("id"))){found=row.optString("id");break;}}
    final String id=found;runOnUiThread(()->{if(!current(session))return;if(id==null){Toast.makeText(this,"La solicitud cambió; actualiza Pedidos",Toast.LENGTH_LONG).show();refresh();return;}requestedInboxTarget=id;go("Inbox");});
   }catch(Exception e){runOnUiThread(()->{if(current(session))Toast.makeText(this,e.getMessage(),Toast.LENGTH_LONG).show();});}
  }).start();
 }
 String items(JSONObject o){StringBuilder b=new StringBuilder();JSONArray a=o.optJSONArray("items");if(a!=null)for(int i=0;i<a.length();i++){JSONObject x=a.optJSONObject(i);b.append(x.optInt("qty")).append(" × ").append(x.optString("name")).append("\n");}return b.toString();} String print(JSONObject o){String p=o.optString("printStatus");return p.equals("sent")?"Enviada a impresora":p.equals("uncertain")?"No confirmada":p.equals("sending")?"Enviando":p.equals("disabled")?"Impresión desactivada":p.equals("manual")?"Pendiente de impresión manual":"Sin imprimir";}
 String printStateLabel(String s){switch(s){case "sending":return "Enviando";case "sent":return "Enviada";case "uncertain":return "No confirmada";case "manual":return "Manual";case "disabled":return "Desactivada";default:return s;}}
 int stateColor(String s){switch(s){case "delivered":return 0xff9BB1AC;case "cancelled":return 0xffD6A0A5;case "preparing":return 0xffD6AA91;case "dispatched":return GOLD;default:return 0xffD6C39A;}}
 void order(JSONObject o,String prefix){
  LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.bottomMargin=dp(12);LinearLayout c=cardInto(body,PANEL,p,()->details(o));
  LinearLayout top=new LinearLayout(this);top.setGravity(Gravity.CENTER_VERTICAL);
  TextView id=text("#"+o.optString("id"),16,INK,true);top.addView(id,new LinearLayout.LayoutParams(0,-2,1));
  TextView total=amount(money(o.optLong("total")),22,INK);total.setGravity(Gravity.END|Gravity.CENTER_VERTICAL);top.addView(total,new LinearLayout.LayoutParams(0,dp(36),1));c.addView(top);
  LinearLayout metadata=new LinearLayout(this);metadata.setGravity(Gravity.CENTER_VERTICAL);
  TextView state=text(o.optString("status"),12,stateColor(stateKey(o)),true);state.setPadding(dp(10),dp(5),dp(10),dp(5));state.setBackground(bg((stateColor(stateKey(o))&0x00ffffff)|0x22000000,14));
  metadata.addView(state,new LinearLayout.LayoutParams(-2,-2));c.addView(metadata);
  c.addView(text(o.optString("name"),16,INK,true));TextView ageLabel=text("",12,MUTED,false);c.addView(ageLabel);
  Runnable ageUpdate=()->{long created=o.optLong("createdAt");long age=created>0?Math.max(0,(System.currentTimeMillis()-created)/60000):0;setTextIfChanged(ageLabel,(o.optString("source").equals("pos")?"Punto físico":"WhatsApp")+" · "+elapsed(created));int color=isActive(o)&&age>=20?INK:MUTED;if(ageLabel.getCurrentTextColor()!=color)ageLabel.setTextColor(color);};
  ageUpdates.add(ageUpdate);ageUpdate.run();
  if(!prefix.isEmpty())c.addView(text(prefix,13,ACCENT,true));homeLine(c,TarsDesign.OUTLINE);c.addView(text(items(o).trim(),14,INK,false));
  homeLine(c,TarsDesign.OUTLINE);c.addView(text(pay(o),13,MUTED,true));
  LinearLayout bottom=new LinearLayout(this);bottom.setGravity(Gravity.CENTER_VERTICAL);bottom.addView(text("Factura · "+print(o),12,MUTED,false),new LinearLayout.LayoutParams(0,-2,1));bottom.addView(text("›",24,PALE,true));c.addView(bottom);
 }
 void details(JSONObject o){String s=stateKey(o);LinearLayout l=vertical();l.setPadding(dp(20),dp(8),dp(20),dp(12));l.addView(text(o.optString("status")+" · "+elapsed(o.optLong("createdAt")),18,GREEN,true));String detail=items(o)+"Total: "+money(o.optLong("total"))+"\n"+pay(o)+"\nCreación: "+date(o.optLong("createdAt"))+"\nConfirmación: "+date(o.optLong("confirmedAt"))+"\nTeléfono: "+o.optString("phone")+"\nEntrega: "+o.optString("delivery")+"\nDirección: "+o.optString("address")+"\nDomicilio: "+money(o.optLong("deliveryFee"))+"\nDomiciliario: "+o.optString("courier")+"\nImpresión: "+print(o);if(!o.isNull("cash"))detail+="\nEfectivo indicado: "+money(o.optLong("cash"))+"\nCambio: "+money(o.optLong("cash")-("mixed".equals(o.optString("payment"))?o.optLong("cashAmount"):o.optLong("total")));JSONArray history=o.optJSONArray("history");if(history!=null)for(int i=0;i<history.length();i++){JSONObject h=history.optJSONObject(i);detail+="\n"+date(h.optLong("at"))+" · "+h.optString("from")+" → "+h.optString("to");}l.addView(text(detail,15,INK,false));l.addView(text("Historial de impresión",17,GREEN,true));JSONArray ph=o.optJSONArray("printHistory");if(ph==null||ph.length()==0)l.addView(text("Sin registros disponibles",13,MUTED,false));else for(int i=ph.length()-1;i>=0;i--){JSONObject h=ph.optJSONObject(i);if(h!=null)l.addView(text(date(h.optLong("at"))+" · "+printStateLabel(h.optString("state"))+" · "+h.optString("reason"),13,INK,false));}if("uncertain".equals(o.optString("printStatus")))l.addView(text("Revisa el papel antes de reimprimir.",14,INK,true));ScrollView sc=new ScrollView(this);sc.addView(l);BottomSheetDialog d=new BottomSheetDialog(this);TextView heading=text("Pedido #"+o.optString("id")+(test?" · PRUEBA":""),24,GREEN,true);l.addView(heading,0);d.setContentView(sc);if(!s.equals("cancelled")&&!s.equals("delivered")||test&&isConfirmed(o))button(l,"Cambiar estado",()->{d.dismiss();states(o);});if(o.optBoolean("hasPhoto"))button(l,"Ver comprobante",()->viewPhoto(o));if(o.optBoolean("hasProof"))button(l,"Ver comprobante WhatsApp",()->viewPaymentProof(o.optString("id")));if(isConfirmed(o))button(l,"Reimprimir factura",()->{d.dismiss();confirm("Imprimir copia","Se enviará un recibo físico.",()->action(orderAction(o,"reprint","")));});if(s.equals("quote"))button(l,"Cotizar domicilio",()->{d.dismiss();EditText e=new EditText(this);e.setInputType(2);new MaterialAlertDialogBuilder(this).setTitle("Valor en pesos").setView(e).setNegativeButton("Cancelar",null).setPositiveButton("Enviar",(x,w)->{try{action(orderAction(o,"quote",Long.parseLong(e.getText().toString())));}catch(Exception ex){Toast.makeText(this,"Monto inválido",Toast.LENGTH_SHORT).show();}}).show();});if(s.equals("verify_transfer")){button(l,"Aprobar transferencia",()->{d.dismiss();confirm("Verificar pago","Comprueba el abono real en el banco antes de aprobar.",()->action(orderAction(o,"proof","approve")));});button(l,"Solicitar otro comprobante",()->{d.dismiss();confirm("Solicitar comprobante","Se notificará al cliente.",()->action(orderAction(o,"proof","reject")));});}if("runtime".equals(o.optString("engine"))){boolean paidNonCash=!"cash".equals(o.optString("payment"))&&(o.optBoolean("verified")||"verify_transfer".equals(s));String chg=o.optString("changeRequest");if(!chg.isEmpty()){l.addView(text("El cliente pide un cambio: "+chg,15,INK,true));button(l,"Marcar cambio atendido",()->{d.dismiss();confirm("Cambio atendido","Se avisará al cliente que el encargado revisó su solicitud.",()->action(orderAction(o,"changeDone",true)));});}if(o.optBoolean("cancelRequest")){l.addView(text("El cliente solicitó cancelar este pedido."+(paidNonCash?" Tiene un pago por transferencia: al aprobar queda una devolución pendiente y se le avisa al cliente.":""),15,INK,true));button(l,"Aprobar cancelación",()->{d.dismiss();confirm("Cancelar pedido",paidNonCash?"Se cancelará el pedido, quedará una devolución pendiente y se avisará al cliente.":"Se cancelará el pedido y se avisará al cliente.",()->action(orderAction(o,"cancelOrder","approve")));});button(l,"Rechazar cancelación",()->{d.dismiss();confirm("Rechazar solicitud","Se avisará al cliente que el pedido sigue su curso.",()->action(orderAction(o,"cancelOrder","reject")));});}else if(paidNonCash&&!"delivered".equals(s)&&!"cancelled".equals(s)&&!o.optBoolean("refundPending"))button(l,"Cancelar y devolver pago",()->{d.dismiss();confirm("Cancelar y devolver","Se cancelará el pedido, quedará una devolución pendiente y se avisará al cliente que el dinero se devolverá lo más pronto posible.",()->action(orderAction(o,"cancelOrder","approve")));});if(o.optBoolean("refundPending")){l.addView(text("Devolución pendiente: "+money(o.optLong("refundAmount")),15,INK,true));button(l,"Marcar dinero devuelto",()->{d.dismiss();confirm("Devolución realizada","Confirma que ya devolviste el dinero. Se avisará al cliente.",()->action(orderAction(o,"refundDone",true)));});}}if(isActive(o)&&o.optString("delivery").equals("delivery"))button(l,"Asignar domiciliario",()->{d.dismiss();assign(o);});button(l,"Cerrar",()->d.dismiss());d.show();d.getBehavior().setState(com.google.android.material.bottomsheet.BottomSheetBehavior.STATE_EXPANDED);}
 void states(JSONObject o){String s=stateKey(o);ArrayList<String> values=new ArrayList<>(),labels=new ArrayList<>();String[] vs={"pending","preparing","dispatched","delivered","cancelled"},ls={"Pendiente","En preparación","pickup".equals(o.optString("delivery"))?"Listo para recoger":"Despachado","pickup".equals(o.optString("delivery"))?"Recogido":"Entregado","Cancelado"};for(int i=0;i<vs.length;i++){String v=vs[i];boolean ok=v.equals("cancelled")?!s.equals("cancelled")&&!s.equals("delivered"):isConfirmed(o)&&(s.equals("pending")&&v.equals("preparing")||s.equals("preparing")&&(v.equals("pending")||v.equals("dispatched"))||s.equals("dispatched")&&v.equals("delivered"));if(ok&&!v.equals(s)){values.add(v);labels.add(ls[i]);}}if(values.isEmpty()){Toast.makeText(this,"No hay cambios permitidos",Toast.LENGTH_SHORT).show();return;}new MaterialAlertDialogBuilder(this).setTitle("Cambiar estado #"+o.optString("id")).setItems(labels.toArray(new String[0]),(d,w)->confirm(labels.get(w),o.optString("source").equals("pos")?"Se guardará el estado del pedido presencial.":"Se guardará el estado y se avisará al cliente por WhatsApp.",()->{JSONObject payload=orderAction(o,"state",values.get(w));if("mixed".equals(o.optString("payment"))&&"delivered".equals(values.get(w))&&o.optLong("cashPending")>0){confirm("Confirmar recaudo", "¿Recibiste "+money(o.optLong("cashPending"))+" en efectivo?",()->{try{payload.put("cashConfirmed",true);}catch(JSONException e){return;}action(payload);});}else action(payload);})).setNegativeButton("Volver",null).show();}
 void assign(JSONObject o){ArrayList<String> ids=new ArrayList<>();JSONArray a=arr("staff");for(int i=0;i<a.length();i++){JSONObject x=a.optJSONObject(i);if(x.optString("role").equals("domiciliario"))ids.add(x.optString("id"));}if(ids.isEmpty()){Toast.makeText(this,"No hay domiciliarios registrados",Toast.LENGTH_LONG).show();return;}new MaterialAlertDialogBuilder(this).setTitle("Asignar domiciliario").setItems(ids.toArray(new String[0]),(d,w)->confirm("Asignar entrega",ids.get(w),()->action(orderAction(o,"assign",ids.get(w))))).show();}

 String cashDraft="";
 int activeProductCount(){int count=0;JSONArray ps=arr("products");for(int i=0;i<ps.length();i++)if(ps.optJSONObject(i).optBoolean("active",true))count++;return count;}
 void cashier(){cashField=null;change=null;section("Nueva venta");JSONArray products=arr("products");if(data.has("catalogRevision")&&activeProductCount()==0)tile("Sin productos","Crea productos desde Ajustes → Productos.",PANEL,()->go("Productos"));cartTotal=0;int units=0;for(int i=0;i<Math.min(512,products.length());i++){JSONObject item=products.optJSONObject(i);if(item!=null&&item.optBoolean("active",true)){cartTotal+=cart[i]*item.optLong("price");units+=cart[i];}}LinearLayout totalCard=tile("Total de la venta","",PALE,null);totalCard.setBackground(TarsDesign.salesGradient(dp(22)));TextView totalAmount=amount(money(cartTotal),36,DARK),unitCount=text(units+" unidades",13,DARK,true);totalCard.addView(totalAmount,new LinearLayout.LayoutParams(-1,dp(52)));totalCard.addView(unitCount);LinearLayout productHeader=new LinearLayout(this);productHeader.setGravity(Gravity.CENTER_VERTICAL);productHeader.addView(text("Productos",23,INK,true),new LinearLayout.LayoutParams(0,-2,1));TextView clearCart=text("Vaciar",14,PALE,true);clearCart.setMinHeight(dp(48));clearCart.setGravity(Gravity.CENTER_VERTICAL);clearCart.setPadding(dp(12),0,0,0);clearCart.setOnClickListener(v->{cart=new int[512];cashDraft="";transferDraft="";mixed=false;transfer=false;photo="";draftId=UUID.randomUUID().toString();render();});productHeader.addView(clearCart);body.addView(productHeader);for(int i=0;i<Math.min(512,products.length());i++){final int ix=i;JSONObject p=products.optJSONObject(i);if(!p.optBoolean("active",true))continue;LinearLayout.LayoutParams productPosition=new LinearLayout.LayoutParams(-1,-2);productPosition.bottomMargin=dp(8);LinearLayout c=cardInto(body,PANEL,productPosition,null);c.setPadding(dp(12),dp(10),dp(12),dp(10));LinearLayout row=new LinearLayout(this);row.setGravity(Gravity.CENTER_VERTICAL);LinearLayout info=vertical();info.addView(text(p.optString("name"),15,INK,true));info.addView(text(money(p.optLong("price")),15,PALE,true));row.addView(info,new LinearLayout.LayoutParams(0,-2,1));TextView q=text(""+cart[i],18,INK,true);q.setGravity(Gravity.CENTER);q.setMinWidth(dp(32));MaterialButton minus=control("−",()->{cart[ix]=Math.max(0,cart[ix]-1);render();});minus.setContentDescription("Quitar "+p.optString("name"));minus.setTextSize(21);minus.setPadding(0,0,0,0);minus.setMinWidth(0);minus.setMinimumWidth(0);minus.setBackgroundTintList(ColorStateList.valueOf(TarsDesign.ACCENT_SURFACE));minus.setTextColor(PALE);row.addView(minus,new LinearLayout.LayoutParams(dp(48),dp(48)));row.addView(q,new LinearLayout.LayoutParams(dp(32),dp(48)));MaterialButton plus=control("+",()->{cart[ix]=Math.min(30,cart[ix]+1);render();});plus.setContentDescription("Agregar "+p.optString("name"));plus.setTextSize(21);plus.setPadding(0,0,0,0);plus.setMinWidth(0);plus.setMinimumWidth(0);row.addView(plus,new LinearLayout.LayoutParams(dp(48),dp(48)));c.addView(row);}
 section("Método de pago");LinearLayout methods=new LinearLayout(this);String[] paymentLabels={"Efectivo","Transferencia","Mixto"};int[] paymentIcons={R.drawable.ic_nav_wallet,R.drawable.ic_nav_wifi,R.drawable.ic_sales};for(int k=0;k<3;k++){final int choice=k;boolean selected=k==(mixed?2:transfer?1:0);LinearLayout.LayoutParams mp=new LinearLayout.LayoutParams(0,-2,1);mp.rightMargin=dp(k==2?0:7);LinearLayout method=cardInto(methods,selected?PALE:PANEL,mp,()->{boolean changed=transfer!=(choice!=0)||mixed!=(choice==2);transfer=choice!=0;mixed=choice==2;if(changed){photo="";if(paymentAccounts!=null)paymentAccounts.clearSelection();}render();if(transfer)paymentAccounts().showSelector();});method.setGravity(Gravity.CENTER);method.setPadding(dp(4),dp(12),dp(4),dp(12));method.setMinimumHeight(dp(78));method.addView(glyph(paymentIcons[k],selected?DARK:PALE),new LinearLayout.LayoutParams(dp(25),dp(25)));TextView label=text(paymentLabels[k],12,selected?DARK:INK,true);label.setGravity(Gravity.CENTER);label.setMaxLines(2);method.addView(label);}LinearLayout.LayoutParams methodPosition=new LinearLayout.LayoutParams(-1,-2);methodPosition.bottomMargin=dp(12);body.addView(methods,methodPosition);
 if(mixed){EditText tf=new TextInputEditText(this);tf.setInputType(2);tf.setText(transferDraft);body.addView(field("Monto transferido",tf));tf.addTextChangedListener(new android.text.TextWatcher(){public void beforeTextChanged(CharSequence s,int st,int c,int a){}public void onTextChanged(CharSequence s,int st,int before,int count){transferDraft=s.toString();photo="";updateChange();}public void afterTextChanged(android.text.Editable e){}});}
 if(!transfer||mixed){cashField=new TextInputEditText(this);cashField.setInputType(2);cashField.setText(cashDraft);LinearLayout cashCard=tile("Pago en efectivo","",PANEL,null);cashCard.addView(field("Dinero recibido",cashField));change=text("",24,GREEN,true);cashCard.addView(change);updateChange();cashField.addTextChangedListener(new android.text.TextWatcher(){public void beforeTextChanged(CharSequence s,int st,int c,int a){}public void onTextChanged(CharSequence s,int st,int before,int count){cashDraft=s.toString();updateChange();}public void afterTextChanged(android.text.Editable e){}});}if(transfer){String bank=paymentAccounts().selectedLabel();button(body,bank.isEmpty()?"Mostrar QR de cobro":"Mostrar QR · "+bank,()->paymentAccounts().showSelector());button(body,photo.isEmpty()?"◎ Fotografiar comprobante":"✓ Foto capturada · repetir",this::takeSaleProof);if(!photo.isEmpty()){ImageView preview=new ImageView(this);byte[] bytes=android.util.Base64.decode(photo,0);preview.setImageBitmap(android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.length));preview.setAdjustViewBounds(true);body.addView(preview,new LinearLayout.LayoutParams(-1,dp(180)));}}
 saleSubmit.setText("Registrar venta · "+money(cartTotal));saleSubmit.setEnabled(cartTotal>0);}
 long cashValue(){try{return Long.parseLong(cashDraft);}catch(Exception e){return 0;}}long transferValue(){try{return Long.parseLong(transferDraft);}catch(Exception e){return 0;}} void updateChange(){if(change==null)return;long t=mixed?transferValue():0;long n=cashValue()-(cartTotal-t);change.setText(styled(mixed&&(t<=0||t>=cartTotal)?"Indica una transferencia parcial válida":(n>=0?"Cambio: ":"Faltante: ")+money(Math.abs(n))));}
 protected void onActivityResult(int r,int c,Intent d){super.onActivityResult(r,c,d);if(r==PaymentAccountsView.PICK){if(c==RESULT_OK&&d!=null&&paymentAccounts!=null)paymentAccounts.picked(d.getData());return;}if(r==ProductCatalogView.PICK&&productCatalog!=null){if(c==RESULT_OK&&d!=null)productCatalog.picked(d.getData());return;}if(r==BusinessSettingsPage.LOGO_PICKER){if(c==RESULT_OK&&d!=null&&d.getData()!=null&&installerPage instanceof BusinessSettingsPage)((BusinessSettingsPage)installerPage).selectLogo(d.getData());return;}if(r==MENU_IMAGE_PICKER){if(c==RESULT_OK&&d!=null&&d.getData()!=null&&menuEditor!=null)menuEditor.select(d.getData());return;}if(r==31&&c==RESULT_OK&&d!=null&&d.getExtras()!=null){Object x=d.getExtras().get("data");if(x instanceof android.graphics.Bitmap){ByteArrayOutputStream out=new ByteArrayOutputStream();((android.graphics.Bitmap)x).compress(android.graphics.Bitmap.CompressFormat.JPEG,90,out);photo=android.util.Base64.encodeToString(out.toByteArray(),android.util.Base64.NO_WRAP);render();}}}
 void submitSale(){if(data==null||busy||cartTotal<=0||(!transfer&&cashValue()<cartTotal)||(transfer&&photo.isEmpty())||(mixed&&(transferValue()<=0||transferValue()>=cartTotal||cashValue()<cartTotal-transferValue()))){Toast.makeText(this,"Revisa productos, efectivo o comprobante",Toast.LENGTH_LONG).show();return;}JSONArray items=new JSONArray();for(int i=0;i<cart.length;i++)if(cart[i]>0)items.put(obj("i",i,"q",cart[i]));JSONObject a=obj("action","create","requestId",draftId,"items",items,"payment",mixed?"mixed":transfer?"transfer":"cash","transferAmount",mixed?transferValue():0,"cash",cashValue(),"photo",transfer?photo:"","verified",transfer);confirm("Registrar "+money(cartTotal),mixed?"Verifica el abono de "+money(transferValue())+" y el efectivo. Cambio: "+money(cashValue()-(cartTotal-transferValue())):transfer?"Confirma que el dinero ingresó al banco y que la foto es legible.":"Cambio a devolver: "+money(cashValue()-cartTotal),()->{if(busy)return;busy=true;final ApiSession session=apiSession();new Thread(()->{try{JSONObject r=request("action",a,session);runOnUiThread(()->{busy=false;if(!current(session))return;cart=new int[512];cashDraft="";transferDraft="";mixed=false;transfer=false;photo="";draftId=java.util.UUID.randomUUID().toString();go("Pedidos");new MaterialAlertDialogBuilder(this).setMessage(r.optString("message")).setPositiveButton("Aceptar",null).show();refresh();});}catch(Exception e){runOnUiThread(()->{busy=false;if(!current(session))return;Toast.makeText(this,e.getMessage()+" · Reintenta sin cambiar el pedido",Toast.LENGTH_LONG).show();});}}).start();});}
 void viewPaymentProof(String id){
  final ApiSession session=apiSession();
  new Thread(()->{try{
   if(!id.matches("(?:d-[a-f0-9-]{36}|[0-9]+)"))throw new IOException("Identificador inválido");
   JSONObject result=request("payment-proof",null,session,"&id="+id,null);
   byte[] bytes=android.util.Base64.decode(result.getString("data"),android.util.Base64.DEFAULT);
   if(bytes.length>2*1024*1024)throw new IOException("Comprobante demasiado grande");
   String mime=result.getString("mime");
   if("application/pdf".equals(mime)){
    File file=File.createTempFile("tars-proof-",".pdf",getCacheDir());
    try{
     try(FileOutputStream out=new FileOutputStream(file)){out.write(bytes);}
     try(android.os.ParcelFileDescriptor fd=android.os.ParcelFileDescriptor.open(file,android.os.ParcelFileDescriptor.MODE_READ_ONLY)){
      android.graphics.pdf.PdfRenderer pdf=new android.graphics.pdf.PdfRenderer(fd);
      try{
       int pages=pdf.getPageCount();if(pages<1)throw new IOException("PDF vacío");
       android.graphics.Bitmap bitmap;
       try(android.graphics.pdf.PdfRenderer.Page page=pdf.openPage(0)){
        float scale=Math.min(2f,1800f/Math.max(page.getWidth(),page.getHeight()));
        bitmap=android.graphics.Bitmap.createBitmap(Math.max(1,Math.round(page.getWidth()*scale)),Math.max(1,Math.round(page.getHeight()*scale)),android.graphics.Bitmap.Config.ARGB_8888);bitmap.eraseColor(Color.WHITE);
        page.render(bitmap,null,null,android.graphics.pdf.PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
       }
       final android.graphics.Bitmap preview=bitmap;runOnUiThread(()->{if(current(session))showProofImage(preview,"Comprobante PDF · página 1 de "+pages+(pages>1?" (consulta el resto en WhatsApp)":""));else preview.recycle();});
      }finally{pdf.close();}
     }
    }finally{file.delete();}
   }else{
    android.graphics.BitmapFactory.Options bounds=new android.graphics.BitmapFactory.Options();bounds.inJustDecodeBounds=true;android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.length,bounds);
    if(bounds.outWidth<=0||bounds.outHeight<=0)throw new IOException("Imagen inválida");
    bounds.inJustDecodeBounds=false;bounds.inSampleSize=1;while(Math.max(bounds.outWidth,bounds.outHeight)/bounds.inSampleSize>2400)bounds.inSampleSize*=2;
    android.graphics.Bitmap bitmap=android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.length,bounds);if(bitmap==null)throw new IOException("Imagen no disponible");
    runOnUiThread(()->{if(current(session))showProofImage(bitmap,"Comprobante de WhatsApp");else bitmap.recycle();});
   }
  }catch(Exception e){runOnUiThread(()->{if(current(session))Toast.makeText(this,"No se pudo mostrar. Revisa WhatsApp: "+e.getMessage(),Toast.LENGTH_LONG).show();});}}).start();
 }
 void showProofImage(android.graphics.Bitmap bitmap,String title){
  LinearLayout panel=vertical();panel.setPadding(dp(8),dp(8),dp(8),dp(8));
  panel.addView(text("Comprueba el abono bancario. La imagen no acredita el pago.",13,MUTED,false));
  ImageView view=new ImageView(this);view.setImageBitmap(bitmap);view.setScaleType(ImageView.ScaleType.MATRIX);
  panel.addView(view,new LinearLayout.LayoutParams(-1,0,1));
  android.graphics.Matrix matrix=new android.graphics.Matrix();float[] scale={1f,1f},last={0,0};
  Runnable reset=()->{if(view.getWidth()==0)return;scale[0]=Math.min((float)view.getWidth()/bitmap.getWidth(),(float)view.getHeight()/bitmap.getHeight());scale[1]=scale[0];matrix.reset();matrix.postScale(scale[0],scale[0]);matrix.postTranslate((view.getWidth()-bitmap.getWidth()*scale[0])/2,(view.getHeight()-bitmap.getHeight()*scale[0])/2);view.setImageMatrix(matrix);};
  view.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->{if(r-l!=or-ol||b-t!=ob-ot)reset.run();});view.post(reset);
  ScaleGestureDetector detector=new ScaleGestureDetector(this,new ScaleGestureDetector.SimpleOnScaleGestureListener(){public boolean onScale(ScaleGestureDetector d){float next=Math.max(scale[0],Math.min(scale[0]*5,scale[1]*d.getScaleFactor()));matrix.postScale(next/scale[1],next/scale[1],d.getFocusX(),d.getFocusY());scale[1]=next;view.setImageMatrix(matrix);return true;}});
  GestureDetector taps=new GestureDetector(this,new GestureDetector.SimpleOnGestureListener(){public boolean onDown(MotionEvent e){return true;}public boolean onDoubleTap(MotionEvent e){reset.run();return true;}});view.setOnTouchListener((v,event)->{taps.onTouchEvent(event);detector.onTouchEvent(event);if(event.getActionMasked()==MotionEvent.ACTION_DOWN){last[0]=event.getX();last[1]=event.getY();}else if(event.getActionMasked()==MotionEvent.ACTION_MOVE&&!detector.isInProgress()&&event.getPointerCount()==1){matrix.postTranslate(event.getX()-last[0],event.getY()-last[1]);view.setImageMatrix(matrix);last[0]=event.getX();last[1]=event.getY();}return true;});
  button(panel,"Restablecer zoom",reset);
  AlertDialog dialog=new MaterialAlertDialogBuilder(this).setTitle(title).setView(panel).setPositiveButton("Cerrar",null).create();
  dialog.setOnDismissListener(d->{view.setImageDrawable(null);bitmap.recycle();});dialog.show();if(dialog.getWindow()!=null){dialog.getWindow().setLayout(-1,-1);dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);}
 }
 void viewPhoto(JSONObject o){final ApiSession session=apiSession();new Thread(()->{try{JSONObject r=request("action",obj("action","photo","id",o.optString("id")),session);byte[] bytes=android.util.Base64.decode(r.optString("message"),0);android.graphics.Bitmap b=android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.length);runOnUiThread(()->{if(!current(session))return;if(b!=null)showProofImage(b,"Comprobante #"+o.optString("id"));});}catch(Exception e){runOnUiThread(()->{if(current(session))Toast.makeText(this,e.getMessage(),Toast.LENGTH_LONG).show();});}}).start();}

 String reportDay="";
 String dayKey(long ms){if(ms<=0)return "";SimpleDateFormat f=new SimpleDateFormat("yyyy-MM-dd",Locale.US);f.setTimeZone(TimeZone.getTimeZone("America/Bogota"));return f.format(new Date(ms));}
 void report(){
  String today=dayKey(System.currentTimeMillis());String selected=reportDay.isEmpty()?today:reportDay;
  button(body,"Fecha: "+selected,()->{String[] d=selected.split("-");android.app.DatePickerDialog picker=new android.app.DatePickerDialog(this,(v,y,m,day)->{reportDay=String.format(Locale.US,"%04d-%02d-%02d",y,m+1,day);reloadPage(0);},Integer.parseInt(d[0]),Integer.parseInt(d[1])-1,Integer.parseInt(d[2]));picker.getDatePicker().setMaxDate(System.currentTimeMillis());picker.show();});
  button(body,"Volver a hoy",()->{reportDay="";reloadPage(0);});
  JSONObject summary=data.optJSONObject("report");if(summary==null||!selected.equals(summary.optString("day"))){tile("Cargando informe","Espera la consulta del servidor",PANEL,null);return;}
  long total=summary.optLong("sales"),cash=summary.optLong("cashSales"),transferTotal=summary.optLong("transferSales"),pos=summary.optLong("posSales"),wa=summary.optLong("whatsappSales");
  int sales=summary.optInt("salesCount"),cancel=summary.optInt("cancelled"),estimated=summary.optInt("cancelledUnknown"),other=summary.optInt("otherUnits");int[] units=new int[512];JSONArray productUnits=summary.optJSONArray("units");if(productUnits!=null)for(int i=0;i<3;i++)units[i]=productUnits.optInt(i);
  LinearLayout summaryCard=tile("Ventas registradas","",PALE,null);summaryCard.setBackground(TarsDesign.salesGradient(dp(22)));summaryCard.addView(amount(money(total),36,DARK),new LinearLayout.LayoutParams(-1,dp(52)));summaryCard.addView(text(sales+" pedidos · "+(test?"Pruebas":"Producción"),13,DARK,true));
  tile("Cancelaciones con fecha registrada",String.valueOf(cancel),PANEL,null);
  tile("Cancelados sin fecha exacta",estimated+" pedidos creados ese día (fecha de cancelación desconocida)",PANEL,null);
  section("Productos vendidos");if(data.has("catalogRevision")){JSONArray ps=arr("products");for(int i=0;i<ps.length();i++){int count=productUnits==null?0:productUnits.optInt(i);if(count>0)tile(ps.optJSONObject(i).optString("name"),count+" unidades",PANEL,null);}}else{String[] names={"Personales","Medianos","Grandes"};for(int i=0;i<3;i++)tile(names[i],units[i]+" unidades",PANEL,null);}if(other>0)tile("Otros productos",other+" unidades",PANEL,null);
  tile("Total de unidades",String.valueOf(units[0]+units[1]+units[2]+other),PANEL,null);
  section("Métodos de pago");tile("Efectivo",money(cash)+" · incluye por recaudar",PANEL,null);tile("Transferencias verificadas",money(transferTotal),PANEL,null);
  section("Canales");tile("Punto físico",money(pos),PANEL,null);tile("WhatsApp",money(wa),PANEL,null);
 }
 void startInboxService(){getSharedPreferences("inbox_lifecycle",0).edit().putBoolean("enabled",true).commit();Intent i=new Intent(this,InboxService.class);try{if(android.os.Build.VERSION.SDK_INT>=26)startForegroundService(i);else startService(i);Toast.makeText(this,"Inicio del servicio solicitado",Toast.LENGTH_SHORT).show();}catch(Exception e){Toast.makeText(this,"Error de servicio: "+e.getClass().getSimpleName(),Toast.LENGTH_LONG).show();}}
 @Override public void onRequestPermissionsResult(int r,String[] p,int[] g){super.onRequestPermissionsResult(r,p,g);if(r==TERMUX_REMOTE_PERMISSION){if(g.length>0&&g[0]==android.content.pm.PackageManager.PERMISSION_GRANTED)setupRemoteWifi();else Toast.makeText(this,"Permiso Termux necesario para acceso remoto.",Toast.LENGTH_LONG).show();return;}if(r==TERMUX_WIFI_PERMISSION){if(g.length>0&&g[0]==android.content.pm.PackageManager.PERMISSION_GRANTED)setupLocalWifi();else Toast.makeText(this,"Permiso Termux necesario para configurar el Wi-Fi.",Toast.LENGTH_LONG).show();return;}if(r==TERMUX_RUN_PERMISSION&&g.length>0&&g[0]==android.content.pm.PackageManager.PERMISSION_GRANTED)recoverSupervisor();if(r==DeliverySettingsPage.ORIGIN_PERMISSION&&installerPage instanceof DeliverySettingsPage)((DeliverySettingsPage)installerPage).useLocation();if(r==82&&g.length>0&&g[0]==android.content.pm.PackageManager.PERMISSION_GRANTED)startInboxService();}
 @Override protected void onNewIntent(Intent i){super.onNewIntent(i);setIntent(i);handleInboxIntent(i);}
 void handleInboxIntent(Intent i){if(i==null||!i.getBooleanExtra("openInbox",false))return;if(!dashboardAuthenticated){pendingInboxIntent=new Intent(i);i.removeExtra("openInbox");return;}String id=i.getStringExtra("chatId");i.removeExtra("openInbox");if(id!=null){String identity=android.util.Base64.encodeToString(hashInboxKey(token),android.util.Base64.NO_WRAP);if(!serverHost.equals(i.getStringExtra("chatHost"))||test!=i.getBooleanExtra("chatMode",true)||!identity.equals(i.getStringExtra("chatIdentity")))return;}go("Inbox");if(id!=null&&!token.isEmpty())openInbox(id);}
 byte[] hashInboxKey(String value){try{return java.security.MessageDigest.getInstance("SHA-256").digest(value.getBytes("UTF-8"));}catch(Exception e){throw new IllegalStateException(e);}}
 void emergencyPanel(){
 final ApiSession session=apiSession();final boolean mode=session.test;
 new Thread(()->{try{JSONObject status=emergencyRequest(session,null);runOnUiThread(()->{if(!current(session))return;
 LinearLayout panel=new LinearLayout(this);panel.setOrientation(LinearLayout.VERTICAL);panel.setPadding(dp(20),dp(8),dp(20),dp(8));
 android.widget.TextView info=new android.widget.TextView(this);info.setText("Administrador: "+status.optString("administrator","No autorizado")+"\nWhatsApp: "+(status.optBoolean("online")?"Conectado":"Desconectado")+"\nInbox: "+(status.optBoolean("inboxConnected")?"Conectado":"Sin contacto reciente"));panel.addView(info);
 android.widget.CheckBox enabled=new android.widget.CheckBox(this);enabled.setText("Activar alertas por WhatsApp");enabled.setChecked(status.optBoolean("enabled"));panel.addView(enabled);
 EditText wait=new EditText(this);wait.setInputType(android.text.InputType.TYPE_CLASS_NUMBER);wait.setHint("Espera en segundos (60–3600)");wait.setText(String.valueOf(status.optInt("waitSeconds",60)));panel.addView(wait);
 android.app.AlertDialog d=new android.app.AlertDialog.Builder(this).setTitle("Alertas de emergencia").setView(panel).setNegativeButton("Cerrar",null).setPositiveButton("Guardar",null).create();d.show();d.getButton(-1).setEnabled(!mode);enabled.setEnabled(!mode);wait.setEnabled(!mode);if(mode)info.append("\nModo TEST: solo consulta.");
 d.getButton(-1).setOnClickListener(v->{if(!current(session))return;int seconds;try{seconds=Integer.parseInt(wait.getText().toString());}catch(Exception e){wait.setError("Valor inválido");return;}if(seconds<60||seconds>3600){wait.setError("Entre 60 y 3600");return;}if(enabled.isChecked()&&!status.optBoolean("configured")){Toast.makeText(this,"Autoriza el número en el servidor",Toast.LENGTH_LONG).show();return;}final JSONObject payload=new JSONObject();try{payload.put("enabled",enabled.isChecked());payload.put("waitSeconds",seconds);}catch(Exception e){return;}d.getButton(-1).setEnabled(false);new Thread(()->{try{JSONObject saved=emergencyRequest(session,payload);if(saved.optBoolean("enabled")!=payload.optBoolean("enabled")||saved.optInt("waitSeconds")!=payload.optInt("waitSeconds"))throw new IOException("Configuración no confirmada");runOnUiThread(()->{if(!current(session))return;if(d.isShowing())d.dismiss();Toast.makeText(this,"Configuración confirmada",Toast.LENGTH_SHORT).show();});}catch(Exception e){runOnUiThread(()->{if(current(session)&&d.isShowing()){d.getButton(-1).setEnabled(true);Toast.makeText(this,"No confirmado. Consulta el estado antes de reintentar.",Toast.LENGTH_LONG).show();}});}}).start();});
 });}catch(Exception e){runOnUiThread(()->Toast.makeText(this,"Alertas no disponibles en este servidor",Toast.LENGTH_LONG).show());}}).start();
 }
 JSONObject emergencyRequest(ApiSession session,JSONObject payload)throws Exception{
  JSONObject result=request("emergency-alert",payload,session);
  if(!result.has("enabled")||!result.has("waitSeconds"))throw new IOException("Respuesta inválida");
  return result;
 }
 void openInbox(){openInbox(null);}
 long inboxListGeneration=0;
 void openInbox(String target){
 if(!dashboardAuthenticated)return;
 final ApiSession session=apiSession();final String k=session.key,h=session.host;final boolean mode=session.test;final long seq=++inboxListGeneration;
 new Thread(()->{try{JSONObject j=request("inbox",null,session);runOnUiThread(()->{if(!current(session)||!tab.equals("Inbox")||seq!=inboxListGeneration)return;JSONArray a=j.optJSONArray("conversations");if(target!=null){if(a!=null)for(int n=0;n<a.length();n++){JSONObject c=a.optJSONObject(n);if(c!=null&&target.equals(c.optString("id"))){showInboxChat(c);return;}}Toast.makeText(this,"Conversación ya no disponible",Toast.LENGTH_LONG).show();return;}renderInboxList(a);});}catch(Exception e){runOnUiThread(()->{if(current(session)&&tab.equals("Inbox")&&seq==inboxListGeneration)Toast.makeText(this,"Inbox: "+e.getMessage(),Toast.LENGTH_LONG).show();});}}).start();
 }
 void renderInboxList(JSONArray a){
 body.removeAllViews();section("Conversaciones");
 EditText search=new TextInputEditText(this);search.setSingleLine(true);body.addView(field("Buscar conversación",search));
 Spinner filters=new Spinner(this);ArrayAdapter<String> choices=new ArrayAdapter<>(this,android.R.layout.simple_spinner_item,new String[]{"Todas","Pendientes","Asignadas"});choices.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);filters.setAdapter(choices);body.addView(filters,new LinearLayout.LayoutParams(-1,dp(48)));
 LinearLayout list=vertical();body.addView(list);final JSONArray[] snapshot={a};Runnable redraw=()->renderInboxCards(list,snapshot[0],search.getText().toString(),filters.getSelectedItemPosition());
 search.addTextChangedListener(new android.text.TextWatcher(){public void beforeTextChanged(CharSequence x,int st,int count,int after){}public void onTextChanged(CharSequence x,int st,int before,int count){redraw.run();}public void afterTextChanged(android.text.Editable x){}});
 filters.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener(){public void onItemSelected(android.widget.AdapterView<?> parent,View view,int position,long id){redraw.run();}public void onNothingSelected(android.widget.AdapterView<?> parent){}});
 redraw.run();pollInboxList(list,snapshot,redraw);
 }
 Runnable inboxListRefresh,inboxChatRefresh;
 final android.content.BroadcastReceiver inboxEvents=new android.content.BroadcastReceiver(){@Override public void onReceive(android.content.Context context,android.content.Intent intent){if(!active||!"Inbox".equals(tab))return;Runnable r=inboxChatDialog!=null?inboxChatRefresh:inboxListRefresh;if(r!=null){timer.removeCallbacks(r);timer.post(r);}}};
 void pollInboxList(LinearLayout list,JSONArray[] snapshot,Runnable redraw){
 final ApiSession session=apiSession();final String k=session.key,h=session.host;final boolean mode=session.test;
 Runnable poll=new Runnable(){boolean fetching=false;boolean valid(){return current(session)&&"Inbox".equals(tab)&&list.getParent()==body;}public void run(){if(!valid())return;if(!active||inboxBusy||inboxChatDialog!=null){timer.postDelayed(this,5000);return;}if(fetching)return;fetching=true;new Thread(()->{JSONArray next=null;try{String cached=InboxService.recentSnapshot(h,k,mode);next=(cached==null?request("inbox",null,session):new JSONObject(cached)).optJSONArray("conversations");}catch(Exception ignored){}final JSONArray result=next;runOnUiThread(()->{fetching=false;if(!valid())return;if(result!=null&&inboxChatDialog==null&&!String.valueOf(result).equals(String.valueOf(snapshot[0]))){int y=scroll.getScrollY();snapshot[0]=result;redraw.run();scroll.post(()->{if(valid())scroll.scrollTo(0,y);});}timer.postDelayed(this,5000);});}).start();}};
 inboxListRefresh=poll;
 timer.postDelayed(poll,5000);
 }
 String inboxReadKey(String id){return serverHost+":"+test+":"+android.util.Base64.encodeToString(hashInboxKey(token),android.util.Base64.NO_WRAP)+":"+id;}
 long latestIncoming(JSONObject c){long at=0;JSONArray a=c.optJSONArray("messages");if(a!=null)for(int i=0;i<a.length();i++){JSONObject m=a.optJSONObject(i);if(m!=null&&"in".equals(m.optString("direction")))at=Math.max(at,m.optLong("at"));}return at;}
 void markInboxRead(JSONObject c){String key=inboxReadKey(c.optString("id"));SharedPreferences p=getSharedPreferences("inbox_read",0);long at=latestIncoming(c);if(at>p.getLong(key,0))p.edit().putLong(key,at).apply();}
 int unreadInbox(JSONObject c){long read=getSharedPreferences("inbox_read",0).getLong(inboxReadKey(c.optString("id")),0);int count=0;JSONArray a=c.optJSONArray("messages");if(a!=null)for(int i=0;i<a.length();i++){JSONObject m=a.optJSONObject(i);if(m!=null&&"in".equals(m.optString("direction"))&&m.optLong("at")>read)count++;}return count;}
 void renderInboxCards(LinearLayout list,JSONArray a,String query,int filter){
 list.removeAllViews();
 ArrayList<JSONObject> chats=new ArrayList<>();if(a!=null)for(int i=0;i<a.length();i++){JSONObject c=a.optJSONObject(i);if(c!=null){JSONObject draft=c.optJSONObject("draftOrder");boolean paymentPending=draft!=null&&"verify_transfer".equals(draft.optString("stage"));boolean pending=paymentPending||"customer".equals(c.optString("assigned"));JSONArray ms=c.optJSONArray("messages");JSONObject last=ms==null?null:ms.optJSONObject(ms.length()-1);String hay=(c.optString("name")+" "+(last==null?"":last.optString("text"))).toLowerCase(Locale.ROOT);if((filter==0||(filter==1&&pending)||(filter==2&&!pending))&&hay.contains(query.toLowerCase(Locale.ROOT).trim()))chats.add(c);}}Collections.sort(chats,(x,y)->Long.compare(y.optLong("at"),x.optLong("at")));
 if(chats.isEmpty())list.addView(text("Sin conversaciones que coincidan",15,MUTED,false));
 for(JSONObject c:chats){LinearLayout item=vertical();item.setBackground(bg(PANEL,16));item.setPadding(dp(14),dp(10),dp(14),dp(10));LinearLayout head=new LinearLayout(this);head.setOrientation(LinearLayout.HORIZONTAL);TextView name=text(c.optString("name","Cliente"),16,INK,true);name.setMaxLines(1);name.setEllipsize(android.text.TextUtils.TruncateAt.END);head.addView(name,new LinearLayout.LayoutParams(0,-2,1));int unread=unreadInbox(c);if(unread>0){TextView badge=text(unread>99?"99+":String.valueOf(unread),12,DARK,true);badge.setBackground(bg(0xffCBB8F5,20));badge.setPadding(dp(8),dp(4),dp(8),dp(4));LinearLayout.LayoutParams badgeParams=new LinearLayout.LayoutParams(-2,-2);badgeParams.rightMargin=dp(8);head.addView(badge,badgeParams);}long at=c.optLong("at");head.addView(text(at>0?new SimpleDateFormat("dd/MM HH:mm",Locale.getDefault()).format(new Date(at)):"",11,MUTED,false));item.addView(head);JSONArray ms=c.optJSONArray("messages");JSONObject last=ms==null?null:ms.optJSONObject(ms.length()-1);TextView preview=text(last==null?"Sin mensajes":("out".equals(last.optString("direction"))?"Tú: ":"")+last.optString("text"),14,MUTED,false);preview.setMaxLines(2);preview.setEllipsize(android.text.TextUtils.TruncateAt.END);item.addView(preview);JSONObject paymentDraft=c.optJSONObject("draftOrder");item.addView(text(paymentDraft!=null&&"verify_transfer".equals(paymentDraft.optString("stage"))?"Transferencia por verificar":c.optBoolean("automated")?"Atención automática":"customer".equals(c.optString("assigned"))?"Pendiente de atención":"Atención asignada",12,0xffCBB8F5,true));LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.bottomMargin=dp(8);list.addView(item,lp);item.setOnClickListener(v->openInbox(c.optString("id")));item.setFocusable(true);}

 }
 android.app.Dialog inboxChatDialog;
 TextView chatIcon(String glyph,String description,int color,Runnable action){TextView v=text(glyph,24,color,true);v.setGravity(Gravity.CENTER);v.setPadding(0,0,0,0);v.setContentDescription(description);v.setBackground(bg(PANEL,24));v.setOnClickListener(w->action.run());return v;}
 void showInboxChat(JSONObject c){
 if(c==null)return;
 LinearLayout l=vertical();l.setBackgroundColor(BG);l.setPadding(dp(16),dp(12),dp(16),dp(12));
 LinearLayout header=new LinearLayout(this);header.setGravity(Gravity.CENTER_VERTICAL);TextView back=chatIcon("←","Volver a conversaciones",INK,()->{if(inboxChatDialog!=null)inboxChatDialog.dismiss();});header.addView(back,new LinearLayout.LayoutParams(dp(48),dp(48)));TextView chatName=text(c.optString("name","Cliente"),20,INK,true);chatName.setPadding(dp(12),0,0,0);header.addView(chatName,new LinearLayout.LayoutParams(0,-2,1));l.addView(header);
 TextView state=text(attentionStatus(c),13,MUTED,true);l.addView(state);
 LinearLayout smartSlot=vertical();l.addView(smartSlot);smartSlot.setVisibility(View.GONE);
 ScrollView history=new ScrollView(this);history.setFillViewport(true);history.setFocusable(false);history.setFocusableInTouchMode(false);LinearLayout messages=vertical();messages.setDescendantFocusability(android.view.ViewGroup.FOCUS_BLOCK_DESCENDANTS);messages.setPadding(dp(4),dp(8),dp(4),dp(8));history.addView(messages);
 JSONArray a=c.optJSONArray("messages");renderChatMessages(messages,a);
 l.addView(history,new LinearLayout.LayoutParams(-1,0,1));history.post(()->history.scrollTo(0,Math.max(0,messages.getHeight()-history.getHeight())));
 EditText reply=new TextInputEditText(this);reply.setInputType( android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE);reply.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(4000)});reply.setMaxLines(4);reply.setHint("Escribe un mensaje…");reply.setTextSize(16);reply.setPadding(dp(14),dp(10),dp(14),dp(10));reply.setBackground(bg(PANEL,22));LinearLayout composer=new LinearLayout(this);composer.setGravity(Gravity.BOTTOM);composer.addView(reply,new LinearLayout.LayoutParams(0,-2,1));
 android.app.Dialog d=new android.app.Dialog(this);d.requestWindowFeature(android.view.Window.FEATURE_NO_TITLE);if(inboxChatDialog!=null)inboxChatDialog.dismiss();inboxChatDialog=d;d.setOnDismissListener(x->{if(inboxChatDialog==d){inboxChatDialog=null;if(!isFinishing()&&"Inbox".equals(tab))openInbox();}});
 final String id=c.optString("id");final String[] requestId={UUID.randomUUID().toString()};final String[] attempted={null};
 TextView menu=chatIcon("⋮","Opciones de atención",INK,()->{});header.addView(menu,new LinearLayout.LayoutParams(dp(48),dp(48)));
 TextView sendStatus=text("",12,MUTED,false);l.addView(sendStatus);final android.content.SharedPreferences pending=getSharedPreferences("inbox_pending",0);final String pendingKey=inboxReadKey(id);
 String saved=pending.getString(pendingKey,null);if(saved!=null){try{JSONObject record=new JSONObject(saved);String savedId=record.getString("requestId"),savedText=record.getString("text");UUID.fromString(savedId);if(savedText.isEmpty()||savedText.length()>4000)throw new IllegalArgumentException();requestId[0]=savedId;attempted[0]=savedText;reply.setText(savedText);sendStatus.setText("Respuesta recuperada · verifica o reintenta");}catch(Exception invalid){sendStatus.setText("Registro pendiente inválido · envío bloqueado");attempted[0]="";}}
 
 TextView send=chatIcon("➤","Enviar respuesta",DARK,()->{});send.setBackground(bg(0xffCBB8F5,24));LinearLayout.LayoutParams sendParams=new LinearLayout.LayoutParams(dp(48),dp(48));sendParams.leftMargin=dp(8);composer.addView(send,sendParams);l.addView(composer);
 send.setOnClickListener(v->{if(inboxBusy)return;String msg=reply.getText().toString().trim();if(msg.isEmpty())return;if(attempted[0]!=null&&!attempted[0].equals(msg)){reply.setError("Verifica el envío anterior antes de cambiar el mensaje");return;}if(!pending.edit().putString(pendingKey,obj("requestId",requestId[0],"text",msg).toString()).commit()){reply.setError("No se pudo guardar la respuesta; no se envió");return;}attempted[0]=msg;inboxBusy=true;send.setEnabled(false);sendStatus.setText("Enviando…");final ApiSession session=apiSession();final String k=session.key,h=session.host;final boolean mode=session.test;final String rid=requestId[0];
 new Thread(()->{boolean confirmed=false;try{JSONObject result=request("inbox",obj("action","reply","id",id,"text",msg,"requestId",rid),session);confirmed=result.has("message")&&!result.has("error");}catch(Exception ignored){}final boolean ok=confirmed;runOnUiThread(()->{if(ok){String stored=pending.getString(pendingKey,"");try{if(rid.equals(new JSONObject(stored).optString("requestId")))pending.edit().remove(pendingKey).commit();}catch(Exception ignored){}}inboxBusy=false;if(!current(session)||inboxChatDialog!=d)return;send.setEnabled(true);if(ok){if(reply.getText().toString().trim().equals(msg))reply.setText("");attempted[0]=null;requestId[0]=UUID.randomUUID().toString();sendStatus.setText("Envío confirmado por TARS");}else{sendStatus.setText("Envío no confirmado · verifica o reintenta el mismo mensaje");reply.setError("No se confirmó el envío");}});}).start();});
 menu.setOnClickListener(v->{android.widget.PopupMenu popup=new android.widget.PopupMenu(this,menu);popup.getMenu().add("Aceptar atención");popup.getMenu().add("Finalizar y reactivar bot");popup.setOnMenuItemClickListener(item->{if(attempted[0]!=null||inboxBusy){Toast.makeText(this,"Resuelve el envío pendiente primero",Toast.LENGTH_SHORT).show();return true;}if(item.getTitle().equals("Aceptar atención"))inboxAction(obj("action","claim","id",id),d);else confirm("Finalizar atención","TARS recuperará el control de este cliente.",()->inboxAction(obj("action","close","id",id),d));return true;});popup.show();});
 d.setContentView(l,new android.view.ViewGroup.LayoutParams(-1,-1));d.show();if(d.getWindow()!=null){d.getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(BG));d.getWindow().setLayout(-1,-1);d.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM|WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);d.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE|WindowManager.LayoutParams.SOFT_INPUT_STATE_HIDDEN);}
 reply.setFocusable(true);reply.setFocusableInTouchMode(true);reply.setShowSoftInputOnFocus(true);reply.setOnClickListener(v->{reply.requestFocus();reply.post(()->{if(d.isShowing()&&reply.hasFocus()){android.view.inputmethod.InputMethodManager ime=(android.view.inputmethod.InputMethodManager)getSystemService(INPUT_METHOD_SERVICE);if(ime!=null)ime.showSoftInput(reply,android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT);}});});
 smartOrderCard(smartSlot,c,reply);if(active)markInboxRead(c);pollChat(d,id,messages,history,state,String.valueOf(a),smartSlot,reply);
 }
 void smartOrderCard(LinearLayout slot,JSONObject conversation,EditText reply){
 JSONObject o=conversation.optJSONObject("activeOrder");
 boolean multiple=conversation.optBoolean("multipleOrders");
 JSONObject draft=conversation.optJSONObject("draftOrder");
 String fingerprint=(o==null?(multiple?"multiple":""):o.toString())+"|"+String.valueOf(draft)+"|"+conversation.optBoolean("canTakeOrder")+"|"+conversation.optBoolean("draftConflict")+"|"+conversation.optString("assigned");
 if(fingerprint.equals(slot.getTag()))return;
 slot.setTag(fingerprint);slot.removeAllViews();slot.setVisibility(View.GONE);
 draftOperations(slot,conversation,draft);
 if(multiple){slot.setVisibility(View.VISIBLE);slot.addView(text("Hay varios pedidos activos. Selecciona el pedido por número en Pedidos.",14,MUTED,false));return;}
 if(conversation.optBoolean("draftConflict")){slot.setVisibility(View.VISIBLE);slot.addView(text("Hay varias solicitudes abiertas. Revisa Pedidos.",14,MUTED,false));return;}
 if(o==null||o.optString("id").isEmpty()||!isActive(o)){
  if(conversation.optBoolean("canTakeOrder")){slot.setVisibility(View.VISIBLE);button(slot,draft==null||draft.optJSONArray("items")==null||draft.optJSONArray("items").length()==0?"Tomar pedido":"Completar solicitud",()->assistedForm(conversation,false));}
  else if(draft!=null&&!draft.optString("id").startsWith("d-")){slot.setVisibility(View.VISIBLE);slot.addView(text("Solicitud protegida. Revisa el pago o envío pendiente.",14,MUTED,false));}
  return;
 }
 slot.setVisibility(View.VISIBLE);
 LinearLayout card=vertical();card.setBackground(bg(0xff242130,16));card.setPadding(dp(12),dp(12),dp(12),dp(12));slot.addView(card);
 LinearLayout top=new LinearLayout(this);top.setGravity(Gravity.CENTER_VERTICAL);
 top.addView(text("▢  Pedido #"+o.optString("id"),18,INK,true),new LinearLayout.LayoutParams(0,-2,1));
 TextView badge=text(o.optString("status"),12,0xffF58747,true);badge.setBackground(bg(0xff443033,20));badge.setPadding(dp(8),dp(5),dp(8),dp(5));top.addView(badge);card.addView(top);
 TextView products=text(items(o).trim().replace("\n"," · "),14,MUTED,false);products.setMaxLines(2);card.addView(products);
 LinearLayout total=new LinearLayout(this);total.setGravity(Gravity.CENTER_VERTICAL);total.addView(text(money(o.optLong("total")),22,INK,true),new LinearLayout.LayoutParams(0,-2,1));total.addView(text("pickup".equals(o.optString("delivery"))?"Recogida":"delivery".equals(o.optString("delivery"))?"Domicilio":o.optString("delivery"),14,MUTED,true));card.addView(total);
 LinearLayout progress=new LinearLayout(this);boolean pickup="pickup".equals(o.optString("delivery"));String[] labels={"Recibido","Preparando",pickup?"Para recoger":"Enviado",pickup?"Recogido":"Entregado"};int stage=o.optInt("progressStage",-1);
 for(int i=0;i<4;i++){LinearLayout part=vertical();LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-2,1);p.rightMargin=dp(3);progress.addView(part,p);View bar=new View(this);bar.setBackground(bg(i<=stage?0xffCBB8F5:0xff494553,4));part.addView(bar,new LinearLayout.LayoutParams(-1,dp(4)));TextView label=text(labels[i],10,MUTED,false);label.setGravity(Gravity.CENTER);part.addView(label);}card.addView(progress);
 TextView selector=text(o.optString("status")+"   ⌄",16,INK,true);selector.setPadding(dp(12),dp(10),dp(12),dp(10));android.graphics.drawable.GradientDrawable outline=new android.graphics.drawable.GradientDrawable();outline.setColor(0xff242130);outline.setCornerRadius(dp(24));outline.setStroke(dp(1),0xff595563);selector.setBackground(outline);card.addView(selector);selector.setOnClickListener(v->{
  if(inboxBusy)return;
  String[] keys={"pending","preparing","dispatched","delivered"};
  String[] labelsNext={"Recibido","En preparación",pickup?"Listo para recoger":"Enviado",pickup?"Recogido":"Entregado"};
  int i=Arrays.asList(keys).indexOf(o.optString("fulfillment"));
  if(i<0||i>=3)return;
  if("mixed".equals(o.optString("payment"))&&i==2&&o.optLong("cashPending")>0){states(o);return;}
  final ApiSession session=apiSession();
  final android.app.Dialog dialog=inboxChatDialog;
  String id=conversation.optString("id");
  new MaterialAlertDialogBuilder(this).setTitle("Cambiar estado").setItems(new String[]{labelsNext[i+1]},(x,w)->{
   if(inboxBusy||!current(session)||dialog!=inboxChatDialog)return;
   inboxBusy=true;selector.setEnabled(false);
   JSONObject payload=obj("action","orderState","id",id,"orderId",o.optString("id"),
      "expected",keys[i],"revision",o.optLong("stateRevision",0),"next",keys[i+1]);
   new Thread(()->{
    String message;
    try{message=request("inbox",payload,session).getString("message");}
    catch(Exception e){message=e.getMessage()+" · Actualiza antes de reintentar";}
    final String result=message;
    runOnUiThread(()->{
     inboxBusy=false;
     if(!current(session)||dialog!=inboxChatDialog)return;
     selector.setEnabled(true);
     Toast.makeText(this,result,Toast.LENGTH_LONG).show();
     if(inboxChatRefresh!=null){timer.removeCallbacks(inboxChatRefresh);timer.post(inboxChatRefresh);}
    });
   }).start();
  }).setNegativeButton("Cancelar",null).show();
 });

 TextView details=text("Ver detalles del pedido",14,MUTED,true);details.setGravity(Gravity.CENTER);details.setPadding(0,dp(10),0,0);card.addView(details);details.setOnClickListener(v->new MaterialAlertDialogBuilder(this).setTitle("Pedido #"+o.optString("id")).setMessage(items(o)+"\nTotal: "+money(o.optLong("total"))+"\nEstado: "+o.optString("status")+"\nEntrega: "+o.optString("delivery")).setPositiveButton("Cerrar",null).show());
 if(o.optBoolean("canChangeLocation")&&(!o.optBoolean("deliveryCaptureSupported")||o.optJSONObject("locationChange")!=null&&Arrays.asList("address","waiting","received","quoted","accepted","extra_proof","extra_review","refund").contains(o.optJSONObject("locationChange").optString("state"))))locationChangeControls(card,conversation,o);
 JSONObject change=o.optJSONObject("change");String changeState=change==null?"":change.optString("state");
 if(o.optBoolean("canModify")){
  if(Arrays.asList("pending","accepted","uncertain","sending").contains(changeState)){
   card.addView(text("Cambio · "+("accepted".equals(changeState)?"Cliente aprobó": "uncertain".equals(changeState)?"Envío incierto":"Esperando aprobación")+" · "+money(change.optLong("total")),14,INK,true));
   if("accepted".equals(changeState))confirmOrderSettlement(card,conversation,o,change);
   button(card,"Descartar propuesta",()->confirm("Descartar cambio","transfer".equals(change.optString("payment"))&&"accepted".equals(changeState)?"Comprueba primero que no se recibió dinero o que fue devuelto realmente. El pedido original se conserva.":"Se conservará el pedido original.",()->submitAssisted(obj("action","discardChange","id",conversation.optString("id"),"orderId",o.optString("id"),"revision",o.optLong("stateRevision"),"code",change.optString("code"),"paymentCleared",true))));
  }else button(card,"Modificar pedido",()->assistedForm(conversation,true));
 }else card.addView(text("Edición protegida por pago, estado o impresión.",12,MUTED,false));
 if(conversation.optBoolean("canTakeOrder"))button(card,draft==null?"Tomar otro pedido":"Completar pedido adicional",()->assistedForm(conversation,false));
 }
 void confirmOrderSettlement(LinearLayout card,JSONObject conversation,JSONObject order,JSONObject change){
  JSONObject settlement=change.optJSONObject("settlement");
  String kind=settlement==null?("transfer".equals(change.optString("payment"))?"transfer":"none"):settlement.optString("kind","none");
  JSONObject action=obj("action","applyChange","id",conversation.optString("id"),"orderId",order.optString("id"),
      "revision",order.optLong("stateRevision"),"code",change.optString("code"),"kitchenConfirmed",true,"cashUncollected",true);
  if(kind.equals("none")){
   button(card,"Aplicar cambio aprobado",()->confirm("Aplicar cambio","Confirma disponibilidad del pedido.",()->submitAssisted(action)));
   return;
  }
  if(kind.equals("transfer")&&!change.optBoolean("proofReceived")){
   card.addView(text("Esperando comprobante de transferencia",13,MUTED,false));return;
  }
  boolean refund=kind.equals("refund");
  card.addView(text("Importe a conciliar: "+money(Math.abs(settlement==null?change.optLong("total"):settlement.optLong("delta"))),14,INK,true));
  button(card,refund?"Registrar devolución y aplicar":"Verificar abono y aplicar",()->{
   EditText reference=new TextInputEditText(this);reference.setHint("Referencia de conciliación");
   new MaterialAlertDialogBuilder(this).setTitle(refund?"Confirma la devolución ya realizada":"Confirma el abono recibido")
    .setView(reference).setNegativeButton("Cancelar",null).setPositiveButton("Confirmar",(dialog,which)->{
     try{
      action.put("reference",reference.getText().toString().trim());
      action.put("refundConfirmed",refund);
      action.put("bankVerified",kind.equals("transfer"));
      action.put("cashVerified",kind.equals("cash"));
      submitAssisted(action);
     }catch(org.json.JSONException ignored){}
    }).show();
  });
 }
 void locationChangeControls(LinearLayout card,JSONObject conversation,JSONObject order){
  JSONObject change=order.optJSONObject("locationChange");String state=change==null?"":change.optString("state");
  String id=conversation.optString("id"),oid=order.optString("id");long revision=order.optLong("stateRevision");
  if(!Arrays.asList("address","waiting","received","quoted","accepted","extra_proof","extra_review","refund").contains(state)||"address".equals(state)){
   button(card,"Solicitar nueva ubicación",()->{
    EditText address=new TextInputEditText(this);address.setHint("Nueva dirección completa");
    new MaterialAlertDialogBuilder(this).setTitle("Cambiar domicilio #"+oid).setView(address).setNegativeButton("Volver",null).setPositiveButton("Solicitar ubicación",(d,w)->submitAssisted(obj("action","requestLocationChange","id",id,"orderId",oid,"revision",revision,"address",address.getText().toString().trim()))).show();
   });
   if(!"address".equals(state))return;
  }
  card.addView(text("Cambio de domicilio · "+state,14,INK,true));
  if(change!=null){
   card.addView(text(change.optString("address"),14,INK,false));
   JSONObject coords=change.optJSONObject("coords");if(coords!=null)button(card,"Consultar nueva ubicación",()->{try{startActivity(new Intent(Intent.ACTION_VIEW,android.net.Uri.parse("https://www.google.com/maps?q="+coords.getDouble("lat")+","+coords.getDouble("lng"))));}catch(Exception ignored){}});
   if(!change.isNull("newTotal"))card.addView(text("Anterior: "+money(order.optLong("total"))+" · Nuevo: "+money(change.optLong("newTotal"))+" · Diferencia: "+money(change.optLong("delta")),14,INK,true));
  }
  if("received".equals(state))button(card,"Cotizar nuevo domicilio",()->{
   EditText fee=new TextInputEditText(this);fee.setInputType(android.text.InputType.TYPE_CLASS_NUMBER);fee.setHint("Tarifa nueva en pesos");
   if(!change.isNull("suggestedFee"))fee.setText(String.valueOf(change.optLong("suggestedFee")));
   new MaterialAlertDialogBuilder(this).setTitle("Confirma cobertura y tarifa").setView(fee).setNegativeButton("Volver",null).setPositiveButton("Enviar cotización",(d,w)->{try{long value=Long.parseLong(fee.getText().toString());if(value<0)throw new Exception();submitAssisted(obj("action","quoteLocationChange","id",id,"orderId",oid,"revision",revision,"fee",value,"deliveryConfirmed",true));}catch(Exception e){Toast.makeText(this,"Tarifa inválida",Toast.LENGTH_LONG).show();}}).show();
  });
  if(Arrays.asList("accepted","extra_review","refund").contains(state))button(card,"extra_review".equals(state)?"Verificar abono y aplicar":"refund".equals(state)?"Registrar devolución y aplicar":"Aplicar domicilio aprobado",()->{
   boolean bank="extra_review".equals(state),refund="refund".equals(state);
   EditText reference=new TextInputEditText(this);reference.setHint("Referencia bancaria");
   MaterialAlertDialogBuilder dialog=new MaterialAlertDialogBuilder(this).setTitle("Confirmar cambio del domicilio").setMessage(bank?"Verifica el comprobante en WhatsApp y el ingreso real en el banco.":refund?"Realiza primero la devolución real de la diferencia.":"Confirma que el nuevo destino está cubierto y el domiciliario conoce el cambio.");
   if(bank||refund)dialog.setView(reference);
   dialog.setNegativeButton("Volver",null).setPositiveButton("Confirmar y aplicar",(d,w)->submitAssisted(obj("action","applyLocationChange","id",id,"orderId",oid,"revision",revision,"deliveryConfirmed",true,"bankVerified",bank,"refundConfirmed",refund,"reference",reference.getText().toString().trim()))).show();
  });
  if("extra_review".equals(state))button(card,"Pedir otro comprobante adicional",()->confirm("Solicitar comprobante","El valor del pedido aún no cambia.",()->submitAssisted(obj("action","rejectLocationProof","id",id,"orderId",oid,"revision",revision))));
  if(Arrays.asList("address","waiting","received","quoted").contains(state))button(card,"Descartar cambio de domicilio",()->confirm("Descartar","Se conservará el domicilio y total original.",()->submitAssisted(obj("action","discardLocationChange","id",id,"orderId",oid,"revision",revision))));
 }
 void submitAssisted(JSONObject payload){
 if(inboxBusy||inboxChatDialog==null)return;
 final ApiSession session=apiSession();final android.app.Dialog chat=inboxChatDialog;
 inboxBusy=true;
 new Thread(()->{
  String message;boolean success;
  try{message=request("inbox",payload,session).getString("message");success=true;}
  catch(Exception e){message=e.getMessage()+" · Verifica el estado antes de repetir.";success=false;}
  final String result=message;final boolean ok=success;
  runOnUiThread(()->{inboxBusy=false;if(!current(session)||chat!=inboxChatDialog)return;
   new MaterialAlertDialogBuilder(this).setTitle(ok?"TARS POS":"Operación no confirmada").setMessage(result).setPositiveButton("Aceptar",null).show();
   if(ok&&"takeOrder".equals(payload.optString("action")))chat.dismiss();
   else if(inboxChatRefresh!=null){timer.removeCallbacks(inboxChatRefresh);timer.post(inboxChatRefresh);}
   refresh();
  });
 }).start();
 }
 EditText assistedInput(LinearLayout l,String hint,String value,int kind){
  EditText e=new TextInputEditText(this);e.setInputType(kind);e.setSingleLine(true);e.setText(value);l.addView(field(hint,e));return e;
 }
 View assistedFieldContainer(EditText e){View v=e;while(v.getParent() instanceof View && !(v instanceof TextInputLayout))v=(View)v.getParent();return v;}
 void assistedForm(JSONObject conversation,boolean modifying){
 if(inboxBusy||inboxChatDialog==null)return;
 final ApiSession session=apiSession();final android.app.Dialog chat=inboxChatDialog;
 final JSONObject confirmed=conversation.optJSONObject("activeOrder");
 final JSONObject draft=modifying?confirmed:conversation.optJSONObject("draftOrder");
 final JSONArray products=arr("products");
 if(products.length()==0||products.length()>512){Toast.makeText(this,"Catálogo no disponible",Toast.LENGTH_LONG).show();return;}
 LinearLayout content=vertical();content.setPadding(dp(16),dp(8),dp(16),dp(8));
 ScrollView sc=new ScrollView(this);sc.addView(content);
 final int[] quantities=new int[512];JSONArray previous=draft==null?null:draft.optJSONArray("items");
 if(previous!=null)for(int i=0;i<previous.length();i++){JSONObject item=previous.optJSONObject(i);if(item==null)continue;for(int j=0;j<products.length();j++)if((modifying||products.optJSONObject(j).optBoolean("active",true))&&(item.has("index")?item.optInt("index")==j:item.optString("name").equals(products.optJSONObject(j).optString("name"))))quantities[j]=item.optInt("qty");}
 final TextView totalView=text("",22,GREEN,true);
 final android.widget.Spinner delivery=new android.widget.Spinner(this);delivery.setAdapter(new android.widget.ArrayAdapter<String>(this,android.R.layout.simple_spinner_dropdown_item,new String[]{"Recoger en el punto","Domicilio"}));
 delivery.setSelection(draft!=null&&"delivery".equals(draft.optString("delivery"))?1:0);
 final EditText fee=new TextInputEditText(this);fee.setInputType(android.text.InputType.TYPE_CLASS_NUMBER);fee.setText(draft==null?"0":String.valueOf(draft.optLong("deliveryFee")));
 final Runnable totalUpdate=()->{
  long subtotal=0,charge=0;
  for(int j=0;j<products.length();j++)subtotal+=(long)quantities[j]*products.optJSONObject(j).optLong("price");
  if(delivery.getSelectedItemPosition()==1)try{charge=Math.max(0,Long.parseLong(fee.getText().toString()));}catch(NumberFormatException ignored){}
  long value=subtotal+charge;
  if(modifying&&delivery.getSelectedItemPosition()==1&&fee.getText().toString().trim().isEmpty()){totalView.setText("Total anterior: "+money(confirmed.optLong("total"))+"\nSubtotal nuevo: "+money(subtotal)+"\nDomicilio: pendiente de cotizar\nNuevo total: pendiente");return;}
  totalView.setText(modifying?"Total anterior: "+money(confirmed.optLong("total"))+"\nSubtotal nuevo: "+money(subtotal)+
      "\nDomicilio: "+money(charge)+"\nTotal nuevo: "+money(value)+"\nDiferencia: "+money(value-confirmed.optLong("total")):"Total: "+money(value));
 };
 for(int j=0;j<products.length();j++){final int index=j;JSONObject product=products.optJSONObject(j);if(!product.optBoolean("active",true)){
  if(modifying&&quantities[j]>0)content.addView(text(quantities[j]+" × "+product.optString("name")+" · precio original",14,MUTED,false));
  continue;
 }LinearLayout row=new LinearLayout(this);row.setGravity(Gravity.CENTER_VERTICAL);row.addView(text(product.optString("name")+" · "+money(product.optLong("price")),14,INK,true),new LinearLayout.LayoutParams(0,-2,1));
 TextView q=text(""+quantities[j],18,INK,true);q.setGravity(Gravity.CENTER);
 MaterialButton minus=control("−",()->{quantities[index]=Math.max(0,quantities[index]-1);q.setText(""+quantities[index]);totalUpdate.run();});
 MaterialButton plus=control("+",()->{quantities[index]=Math.min(30,quantities[index]+1);q.setText(""+quantities[index]);totalUpdate.run();});
 minus.setMinWidth(0);minus.setMinimumWidth(0);minus.setPadding(0,0,0,0);plus.setMinWidth(0);plus.setMinimumWidth(0);plus.setPadding(0,0,0,0);
 row.addView(minus,new LinearLayout.LayoutParams(dp(42),dp(44)));row.addView(q,new LinearLayout.LayoutParams(dp(32),dp(44)));row.addView(plus,new LinearLayout.LayoutParams(dp(42),dp(44)));content.addView(row);}
 EditText name=null,phone=null,address=null;android.widget.Spinner payment=new android.widget.Spinner(this);payment.setAdapter(new android.widget.ArrayAdapter<String>(this,android.R.layout.simple_spinner_dropdown_item,new String[]{"Efectivo","Transferencia"}));
 {
  name=assistedInput(content,"Nombre del destinatario",draft==null?conversation.optString("name",""):draft.optString("name"),android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_FLAG_CAP_WORDS);
  phone=assistedInput(content,"Teléfono del destinatario",draft==null?"":draft.optString("phone"),android.text.InputType.TYPE_CLASS_PHONE);
  content.addView(text("Entrega",13,MUTED,true));content.addView(delivery);
  address=assistedInput(content,modifying?"Dirección":"Dirección y barrio",draft==null?"":draft.optString("address"),android.text.InputType.TYPE_CLASS_TEXT);
  if(modifying){content.addView(text("Puedes cambiar la modalidad de entrega sin crear otro pedido.",13,MUTED,false));}else content.addView(text("El domicilio se cotizará después de recibir la ubicación del cliente.",13,MUTED,false));content.addView(text("Forma de pago",13,MUTED,true));content.addView(payment);
  payment.setSelection(draft!=null&&"transfer".equals(draft.optString("assistedPayment",draft.optString("payment")))?1:0);
  if(modifying)content.addView(text("El cliente aprobará todos los cambios. Si cambia a transferencia, verifica el abono antes de aplicar.",13,MUTED,false));else if(confirmed!=null)content.addView(text("Pedido adicional separado del #"+confirmed.optString("id")+".",13,MUTED,false));
 }
 final EditText neighborhood=modifying?assistedInput(content,"Barrio",confirmed.optString("neighborhood"),1):null;
 JSONObject originalCoords=modifying?confirmed.optJSONObject("coords"):null;
 int decimal=android.text.InputType.TYPE_CLASS_NUMBER|android.text.InputType.TYPE_NUMBER_FLAG_SIGNED|android.text.InputType.TYPE_NUMBER_FLAG_DECIMAL;
 final EditText lat=modifying?assistedInput(content,"Latitud",originalCoords==null?"":originalCoords.optString("lat"),decimal):null;
 final EditText lng=modifying?assistedInput(content,"Longitud",originalCoords==null?"":originalCoords.optString("lng"),decimal):null;
 final EditText notes=modifying?assistedInput(content,"Observaciones",confirmed.optString("notes"),1):null;
 final EditText received=modifying?assistedInput(content,"Dinero ya recibido (COP)",confirmed.optString("amountReceived","0"),2):null;
 final android.widget.CheckBox route=new android.widget.CheckBox(this);route.setText("Recalcular ruta al enviar");
 final boolean captureSupported=modifying&&confirmed.optBoolean("deliveryCaptureSupported");
 final JSONObject[] capture={modifying?confirmed.optJSONObject("deliveryCapture"):null};
 final String[] lastCapture={""}; final boolean[] captureBusy={false};
 final TextView captureStatus=text("",14,MUTED,true);
 final MaterialButton[] askLocation={null},discardLocation={null},openMap={null};
 final LinearLayout deliveryExtras=vertical();
 final LinearLayout advanced=vertical();
 final Runnable[] applyCapture={null};
 final Runnable[] pollCapture={null};
 if(modifying){
  View addressField=assistedFieldContainer(address),neighborhoodField=assistedFieldContainer(neighborhood);
  content.removeView(addressField);content.removeView(neighborhoodField);
  deliveryExtras.addView(addressField);deliveryExtras.addView(neighborhoodField);
  View latField=assistedFieldContainer(lat),lngField=assistedFieldContainer(lng);
  content.removeView(latField);content.removeView(lngField);advanced.addView(latField);advanced.addView(lngField);
  deliveryExtras.addView(captureStatus);
  if(captureSupported){
   askLocation[0]=control("Solicitar ubicación al cliente",()->{if(captureBusy[0]||inboxBusy)return;captureBusy[0]=true;askLocation[0].setEnabled(false);captureStatus.setText("Solicitando ubicación…");new Thread(()->{try{request("inbox",obj("action","requestDeliveryCapture","id",conversation.optString("id"),"orderId",confirmed.optString("id"),"revision",confirmed.optLong("stateRevision")),session);runOnUiThread(()->{captureBusy[0]=false;if(fee.isAttachedToWindow()){captureStatus.setText("Esperando ubicación por WhatsApp");pollCapture[0].run();}});}catch(Exception e){runOnUiThread(()->{captureBusy[0]=false;if(fee.isAttachedToWindow()){askLocation[0].setEnabled(true);captureStatus.setText(e.getMessage());}});}},"tars-location-request").start();});deliveryExtras.addView(askLocation[0]);
   discardLocation[0]=control("Descartar solicitud de ubicación",()->{JSONObject c=capture[0];if(c==null||captureBusy[0])return;confirm("Descartar solicitud","El pedido original se conserva.",()->{captureBusy[0]=true;new Thread(()->{try{request("inbox",obj("action","discardDeliveryCapture","id",conversation.optString("id"),"orderId",confirmed.optString("id"),"revision",confirmed.optLong("stateRevision"),"captureId",c.optString("id")),session);runOnUiThread(()->{captureBusy[0]=false;pollCapture[0].run();});}catch(Exception e){runOnUiThread(()->{captureBusy[0]=false;captureStatus.setText(e.getMessage());});}}).start();});});deliveryExtras.addView(discardLocation[0]);
  }
  openMap[0]=control("Ver ubicación en Maps",()->{try{double a=Double.parseDouble(lat.getText().toString()),b=Double.parseDouble(lng.getText().toString());if(!Double.isFinite(a)||!Double.isFinite(b)||Math.abs(a)>90||Math.abs(b)>180)throw new Exception();android.net.Uri uri=android.net.Uri.parse("geo:"+a+","+b+"?q="+a+","+b);try{startActivity(new Intent(Intent.ACTION_VIEW,uri));}catch(Exception noMap){startActivity(new Intent(Intent.ACTION_VIEW,android.net.Uri.parse("https://www.google.com/maps/search/?api=1&query="+a+","+b)));}}catch(Exception e){Toast.makeText(this,"Ubicación no disponible",Toast.LENGTH_SHORT).show();}});deliveryExtras.addView(openMap[0]);
  deliveryExtras.addView(field("Tarifa de domicilio (COP)",fee));
  button(deliveryExtras,"Coordenadas y cotización avanzada",()->advanced.setVisibility(advanced.getVisibility()==View.VISIBLE?View.GONE:View.VISIBLE));
  advanced.addView(route);
  button(advanced,"Cotizar con estas coordenadas",()->{
   double latitude,longitude;
   try{
    latitude=Double.parseDouble(lat.getText().toString().replace(',','.'));
    longitude=Double.parseDouble(lng.getText().toString().replace(',','.'));
    if(Double.isNaN(latitude)||Double.isNaN(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180)throw new NumberFormatException();
   }catch(NumberFormatException invalid){lat.setError("Coordenadas inválidas");return;}
   JSONObject target=obj("lat",latitude,"lng",longitude);
   new Thread(()->{
    try{
     JSONObject quote=request("delivery-simulate",target,session);
     runOnUiThread(()->{
      if(!current(session)||chat!=inboxChatDialog||!fee.isAttachedToWindow())return;
      if(quote.optBoolean("available")){fee.setText(quote.optString("fee"));route.setChecked(false);}
      else Toast.makeText(this,quote.optString("message"),Toast.LENGTH_LONG).show();
     });
    }catch(Exception failure){runOnUiThread(()->Toast.makeText(this,failure.getMessage(),Toast.LENGTH_LONG).show());}
   },"tars-order-quote").start();
  });
  advanced.setVisibility(View.GONE);deliveryExtras.addView(advanced);
  content.addView(deliveryExtras,content.indexOfChild(delivery)+1);
 }
 final EditText n=name,p=phone,ad=address;
 applyCapture[0]=()->{if(!modifying)return;JSONObject c=capture[0];String state=c==null?"":c.optString("state"),quoteState=c==null?"":c.optString("quoteState");boolean pending=Arrays.asList("waiting_location","waiting_address","ready").contains(state);String stamp=c==null?"":c.toString();
  if(!stamp.equals(lastCapture[0])){lastCapture[0]=stamp;if(pending){delivery.setSelection(1);JSONObject coords=c.optJSONObject("coords");if(coords!=null){lat.setText(coords.optString("lat"));lng.setText(coords.optString("lng"));}else{lat.setText("");lng.setText("");}if(!c.optString("address").isEmpty())ad.setText(c.optString("address"));if(!c.optString("neighborhood").isEmpty())neighborhood.setText(c.optString("neighborhood"));if("automatic".equals(quoteState)&&!c.isNull("suggestedFee"))fee.setText(c.optString("suggestedFee"));else if(!"calculating".equals(quoteState))fee.setText("");route.setChecked(false);}else if("cancelled".equals(state)||"expired".equals(state)){delivery.setSelection("delivery".equals(confirmed.optString("delivery"))?1:0);ad.setText(confirmed.optString("address"));neighborhood.setText(confirmed.optString("neighborhood"));lat.setText(originalCoords==null?"":originalCoords.optString("lat"));lng.setText(originalCoords==null?"":originalCoords.optString("lng"));fee.setText(String.valueOf(confirmed.optLong("deliveryFee")));route.setChecked(false);}}
  if(askLocation[0]!=null){askLocation[0].setEnabled(!pending&&!captureBusy[0]);discardLocation[0].setVisibility(pending?View.VISIBLE:View.GONE);discardLocation[0].setEnabled(!captureBusy[0]);}
  if(pending){deliveryExtras.setVisibility(View.VISIBLE);captureStatus.setText("waiting_location".equals(state)?"Esperando ubicación por WhatsApp":"waiting_address".equals(state)?"Ubicación recibida o no disponible · esperando dirección y barrio":"automatic".equals(quoteState)?"Ubicación y dirección recibidas · "+String.format(java.util.Locale.US,"%.1f km",c.optDouble("km",0))+" · tarifa sugerida "+money(c.optLong("suggestedFee")):"calculating".equals(quoteState)?"Calculando ruta…":"Datos recibidos · confirma tarifa manual");}
  else captureStatus.setText("cancelled".equals(state)?"Solicitud descartada · pedido original intacto":"expired".equals(state)?"Solicitud vencida · solicita otra o cotiza manualmente":"Solicita ubicación o ingresa los datos manualmente");
  captureStatus.setTextColor(pending&&"ready".equals(state)&&"automatic".equals(quoteState)?0xff86efac:pending?0xffeab308:MUTED);
  openMap[0].setEnabled(!lat.getText().toString().isEmpty()&&!lng.getText().toString().isEmpty());totalUpdate.run();};
 delivery.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener(){public void onItemSelected(android.widget.AdapterView<?> v,View x,int at,long id){if(ad!=null){ad.setEnabled(at==1);fee.setEnabled(at==1);if(modifying){JSONObject c=capture[0];boolean pending=c!=null&&Arrays.asList("waiting_location","waiting_address","ready").contains(c.optString("state"));deliveryExtras.setVisibility(at==1||pending?View.VISIBLE:View.GONE);if(at==1&&"pickup".equals(confirmed.optString("delivery"))&&!pending)fee.setText("");}}totalUpdate.run();}public void onNothingSelected(android.widget.AdapterView<?> v){}});
 fee.addTextChangedListener(new android.text.TextWatcher(){public void beforeTextChanged(CharSequence s,int a,int c,int f){}public void onTextChanged(CharSequence s,int a,int b,int c){totalUpdate.run();}public void afterTextChanged(android.text.Editable e){}});
 if(modifying){android.text.TextWatcher mapWatcher=new android.text.TextWatcher(){public void beforeTextChanged(CharSequence s,int a,int c,int f){}public void onTextChanged(CharSequence s,int a,int b,int c){openMap[0].setEnabled(!lat.getText().toString().isEmpty()&&!lng.getText().toString().isEmpty());}public void afterTextChanged(android.text.Editable e){}};lat.addTextChangedListener(mapWatcher);lng.addTextChangedListener(mapWatcher);}
 content.addView(totalView);totalUpdate.run();
 androidx.appcompat.app.AlertDialog form=new MaterialAlertDialogBuilder(this).setTitle(modifying?"Modificar pedido #"+confirmed.optString("id"):"Tomar pedido · WhatsApp").setView(sc).setNegativeButton("Cancelar",null).setPositiveButton(modifying?"Enviar propuesta":"Enviar resumen",null).create();
 form.setOnShowListener(v->form.getButton(android.content.DialogInterface.BUTTON_POSITIVE).setOnClickListener(x->{
  if(!current(session)||chat!=inboxChatDialog||inboxBusy){form.dismiss();return;}
  JSONArray chosen=new JSONArray();for(int i=0;i<products.length();i++)if(quantities[i]>0)chosen.put(obj("i",i,"q",quantities[i]));
  if(chosen.length()==0){Toast.makeText(this,"Selecciona los productos",Toast.LENGTH_SHORT).show();return;}
  JSONObject payload;
  if(modifying){
   JSONObject locCapture=capture[0];String captureState=locCapture==null?"":locCapture.optString("state");boolean capturePending=Arrays.asList("waiting_location","waiting_address","ready").contains(captureState);
   if(captureBusy[0]||(capturePending&&(!"ready".equals(captureState)||"calculating".equals(locCapture.optString("quoteState"))||delivery.getSelectedItemPosition()!=1))){Toast.makeText(this,"Espera los datos del cliente o descarta la solicitud",Toast.LENGTH_LONG).show();return;}
   String recipient=n.getText().toString().trim(),tel=p.getText().toString().trim(),location=ad.getText().toString().trim();boolean home=delivery.getSelectedItemPosition()==1;long charge=0;
   if(home){try{charge=Long.parseLong(fee.getText().toString());}catch(Exception e){fee.setError("Valor entero requerido");return;}}
   if(recipient.length()<2){n.setError("Nombre requerido");return;}if(!tel.replaceAll("[\\s()+-]","").matches("(57)?[0-9]{10}")){p.setError("Teléfono colombiano");return;}if(home&&location.length()<5){ad.setError("Dirección completa");return;}if(home&&capturePending&&neighborhood.getText().toString().trim().length()<2){neighborhood.setError("Barrio requerido");return;}if(charge<0||charge>99999999){fee.setError("Valor inválido");return;}
   Object point=JSONObject.NULL;
   if(home&&(!lat.getText().toString().isEmpty()||!lng.getText().toString().isEmpty()||route.isChecked())){
    try{
     double latitude=Double.parseDouble(lat.getText().toString().replace(',','.'));
     double longitude=Double.parseDouble(lng.getText().toString().replace(',','.'));
     if(Double.isNaN(latitude)||Double.isNaN(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180)throw new NumberFormatException();
     point=obj("lat",latitude,"lng",longitude);
    }catch(NumberFormatException invalid){lat.setError("Coordenadas inválidas");return;}
   }
   long paid;
   try{paid=Long.parseLong(received.getText().toString());if(paid<0)throw new NumberFormatException();}
   catch(NumberFormatException invalid){received.setError("Importe inválido");return;}
   String mode=home?"delivery":"pickup", method=payment.getSelectedItemPosition()==1?"transfer":"cash";
   JSONObject details=obj("name",recipient,"phone",tel,"delivery",mode,"address",location,"fee",charge,"payment",method,
          "neighborhood",neighborhood.getText().toString().trim(),"coords",point,"notes",notes.getText().toString().trim(),"autoQuote",home&&route.isChecked());
   payload=obj("action","proposeChange","id",conversation.optString("id"),"orderId",confirmed.optString("id"),"revision",confirmed.optLong("stateRevision"),"items",chosen,"requestId",UUID.randomUUID().toString(),"kitchenConfirmed",true,"cashUncollected",true,"deliveryConfirmed",true,"received",paid,"details",details,"captureId",capturePending?locCapture.optString("id"):"");
   ArrayList<String> changed=new ArrayList<>();
   if(!recipient.equals(confirmed.optString("name")))changed.add("nombre");
   if(!tel.equals(confirmed.optString("phone")))changed.add("teléfono");
   if(!mode.equals(confirmed.optString("delivery")))changed.add("entrega");
   if(!method.equals(confirmed.optString("payment")))changed.add("pago");
   if(!location.equals(confirmed.optString("address")))changed.add("dirección");
   if(!details.optString("neighborhood").equals(confirmed.optString("neighborhood")))changed.add("barrio");
   if(!details.optString("notes").equals(confirmed.optString("notes")))changed.add("observaciones");
   if(!sameJson(details.optJSONObject("coords"),originalCoords,false))changed.add("ubicación");
   if(route.isChecked()||charge!=confirmed.optLong("deliveryFee"))changed.add("tarifa");
   boolean itemsChanged=previous==null||chosen.length()!=previous.length();
   if(previous!=null)for(int i=0;i<previous.length();i++){JSONObject item=previous.optJSONObject(i);int index=item.optInt("index",-1);if(index<0||index>=quantities.length||quantities[index]!=item.optInt("qty"))itemsChanged=true;}
   if(itemsChanged)changed.add("productos");
   if(changed.isEmpty()){Toast.makeText(this,"No hay campos modificados",Toast.LENGTH_SHORT).show();return;}
   confirm("Enviar propuesta","Campos modificados: "+android.text.TextUtils.join(", ",changed)+". Verifica disponibilidad, cobertura y dinero recibido.",
        ()->{form.dismiss();submitAssisted(payload);});return;
  }
  String recipient=n.getText().toString().trim(),tel=p.getText().toString().trim(),location=ad.getText().toString().trim();boolean home=delivery.getSelectedItemPosition()==1;long charge=0;
  if(home)charge=0;
  if(recipient.length()<2){n.setError("Nombre requerido");return;}if(!tel.replaceAll("[\\s()+-]","").matches("(57)?[0-9]{10}")){p.setError("Teléfono colombiano");return;}if(home&&location.length()<5){ad.setError("Dirección completa");return;}if(charge<0||charge>99999999){fee.setError("Valor inválido");return;}
  payload=obj("action","takeOrder","id",conversation.optString("id"),"orderId",draft==null?"":draft.optString("id"),"expected",draft==null?"":draft.optString("stage"),"revision",draft==null?0:draft.optLong("stateRevision"),"items",chosen,"requestId",UUID.randomUUID().toString(),"name",recipient,"phone",tel,"delivery",home?"delivery":"pickup","address",location,"fee",charge,"payment",payment.getSelectedItemPosition()==1?"transfer":"cash","additional",confirmed!=null);
  form.dismiss();confirm("Enviar pedido",home?"TARS solicitará la ubicación y cotizará antes de enviar el resumen.":"El cliente recibirá el resumen para confirmar el pedido y el pago.",()->submitAssisted(payload));
 }));
 form.show();if(form.getWindow()!=null)form.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
 if(modifying){applyCapture[0].run();if(captureSupported){pollCapture[0]=new Runnable(){boolean fetching=false;public void run(){if(!form.isShowing()||!current(session)||chat!=inboxChatDialog||fetching)return;fetching=true;new Thread(()->{JSONObject found=null;try{JSONArray rows=request("inbox",null,session).optJSONArray("conversations");if(rows!=null)for(int i=0;i<rows.length();i++){JSONObject c=rows.optJSONObject(i);if(c!=null&&conversation.optString("id").equals(c.optString("id"))){found=c.optJSONObject("activeOrder");break;}}}catch(Exception ignored){}final JSONObject order=found;runOnUiThread(()->{fetching=false;if(!form.isShowing()||!current(session)||chat!=inboxChatDialog)return;if(order!=null&&confirmed.optString("id").equals(order.optString("id"))&&confirmed.optLong("stateRevision")==order.optLong("stateRevision")){capture[0]=order.optJSONObject("deliveryCapture");applyCapture[0].run();}timer.removeCallbacks(this);timer.postDelayed(this,2500);});},"tars-location-poll").start();}};form.setOnDismissListener(d->timer.removeCallbacks(pollCapture[0]));timer.post(pollCapture[0]);}}
 }
 void renderChatMessages(LinearLayout messages,JSONArray a){
 messages.removeAllViews();
 if(a==null||a.length()==0)messages.addView(text("Sin mensajes registrados",14,MUTED,false));
 else for(int i=Math.max(0,a.length()-200);i<a.length();i++){JSONObject m=a.optJSONObject(i);if(m==null)continue;boolean incoming="in".equals(m.optString("direction"));LinearLayout bubble=vertical();bubble.setBackground(bg(incoming?PANEL:0xff514267,16));bubble.setPadding(dp(10),dp(5),dp(10),dp(5));TextView message=text(m.optString("text"),15,INK,false);message.setMaxWidth((int)(getResources().getDisplayMetrics().widthPixels*0.60));message.setTextIsSelectable(false);message.setPadding(0,0,0,0);bubble.addView(message);JSONObject point=m.optJSONObject("coords");if(validMapPoint(point))button(bubble,"Abrir ubicación en Maps",()->openMapPoint(point));long at=m.optLong("at");if(at>0){TextView stamp=text(new SimpleDateFormat("HH:mm",Locale.getDefault()).format(new Date(at)),11,MUTED,false);stamp.setGravity(Gravity.END);stamp.setPadding(0,dp(2),0,0);bubble.addView(stamp);}LinearLayout.LayoutParams bp=new LinearLayout.LayoutParams(-2,-2);bp.gravity=incoming?Gravity.START:Gravity.END;bp.bottomMargin=dp(5);messages.addView(bubble,bp);}

 }
 void pollChat(android.app.Dialog d,String id,LinearLayout messages,ScrollView history,TextView state,String initial,LinearLayout smartSlot,EditText reply){
 final ApiSession session=apiSession();final String k=session.key,h=session.host;final boolean mode=session.test;final String[] previous={initial};
 Runnable poll=new Runnable(){boolean fetching=false;public void run(){if(!current(session)||inboxChatDialog!=d||!d.isShowing())return;if(!active||inboxBusy){timer.postDelayed(this,4000);return;}if(fetching)return;fetching=true;new Thread(()->{JSONObject found=null;boolean ok=false;try{String cached=InboxService.recentSnapshot(h,k,mode);JSONObject j=cached==null?request("inbox",null,session):new JSONObject(cached);JSONArray list=j.optJSONArray("conversations");if(list!=null){ok=true;for(int i=0;i<list.length();i++){JSONObject c=list.optJSONObject(i);if(c!=null&&id.equals(c.optString("id"))){found=c;break;}}}}catch(Exception ignored){}final JSONObject c=found;final boolean success=ok;runOnUiThread(()->{fetching=false;if(!current(session)||inboxChatDialog!=d||!d.isShowing())return;if(success&&c!=null){smartOrderCard(smartSlot,c,reply);if(active&&d.isShowing()&&d.getWindow()!=null&&d.getWindow().getDecorView().hasWindowFocus())markInboxRead(c);state.setText(attentionStatus(c));JSONArray a=c.optJSONArray("messages");String next=String.valueOf(a);if(!next.equals(previous[0])){previous[0]=next;int y=history.getScrollY();boolean bottom=!history.canScrollVertically(1);renderChatMessages(messages,a);history.post(()->{if(bottom)history.fullScroll(View.FOCUS_DOWN);else history.scrollTo(0,y);});}}else{if(success)smartOrderCard(smartSlot,new JSONObject(),reply);state.setText(success?"Conversación no disponible":"Sin actualización · reintentando");}timer.postDelayed(this,4000);});}).start();}};
 inboxChatRefresh=poll;
 timer.postDelayed(poll,4000);
 }
 boolean inboxBusy=false;
 void inboxAction(JSONObject payload,android.app.Dialog dialog){
 if(inboxBusy)return;inboxBusy=true;final ApiSession session=apiSession();
 new Thread(()->{try{JSONObject r=request("inbox",payload,session);runOnUiThread(()->{inboxBusy=false;if(!current(session)||inboxChatDialog!=dialog)return;dialog.dismiss();Toast.makeText(this,r.optString("message"),Toast.LENGTH_LONG).show();if(tab.equals("Inbox"))openInbox();});}catch(Exception e){runOnUiThread(()->{inboxBusy=false;if(current(session)&&inboxChatDialog==dialog)new MaterialAlertDialogBuilder(this).setTitle("Operación no confirmada").setMessage(e.getMessage()+". Verifica el estado antes de repetir.").setPositiveButton("Aceptar",null).show();});}}).start();
 }
 private static final int MENU_IMAGE_PICKER=318;
 private MenuEditor menuEditor;
 void openWhatsAppMenu(){
  if(!commercialServer()){Toast.makeText(this,"Conecta al servidor comercial",Toast.LENGTH_SHORT).show();return;}
  final ApiSession session=apiSession();
  final InstallerPage page=installerPage;
  new Thread(()->{
   try{
    JSONObject config=request("whatsapp-menu",null,session);
    runOnUiThread(()->{if(current(session)&&((page!=null&&installerPage==page)||(page==null&&tab.equals("WhatsApp"))))new MenuEditor(session,config).show();});
   }catch(Exception e){runOnUiThread(()->{if(current(session))Toast.makeText(this,e.getMessage(),Toast.LENGTH_LONG).show();});}
  }).start();
 }

 private final class MenuEditor {
  final ApiSession session;
  final long revision;
  final CheckBox enabled=new CheckBox(MainActivity.this);
  final ImageView preview=new ImageView(MainActivity.this);
  final TextView imageStatus=text("",14,MUTED,false);
  final TextView messagePreview=text("",15,INK,false);
  final EditText welcome=new TextInputEditText(MainActivity.this), delivery=new TextInputEditText(MainActivity.this);
  final EditText pickup=new TextInputEditText(MainActivity.this), farewell=new TextInputEditText(MainActivity.this);
  final EditText deliveryQuestion=new TextInputEditText(MainActivity.this),transferInfo=new TextInputEditText(MainActivity.this),menuText=new TextInputEditText(MainActivity.this);
  final Spinner menuMode=new Spinner(MainActivity.this);
  final JSONObject config;
  AlertDialog dialog;
  boolean imageEdited,loading;
  String image;
  MenuEditor(ApiSession session,JSONObject config){
   this.session=session;this.config=config;this.revision=config.optLong("revision");
   this.image=config.isNull("image")?null:config.optString("image",null);
  }
  void show(){
   LinearLayout panel=vertical();panel.setPadding(dp(16),dp(8),dp(16),dp(8));
   ScrollView scrollView=new ScrollView(MainActivity.this);scrollView.addView(panel);
   enabled.setText("Enviar el menú automáticamente");enabled.setChecked(config.optBoolean("enabled"));panel.addView(enabled);
   boolean supportsMode=config.has("menuMode");if(supportsMode){panel.addView(text("Formato del menú",15,INK,true));menuMode.setAdapter(new android.widget.ArrayAdapter<String>(MainActivity.this,android.R.layout.simple_spinner_dropdown_item,new String[]{"Solo texto","Texto e imagen","Solo imagen"}));menuMode.setSelection("image".equals(config.optString("menuMode"))?2:"both".equals(config.optString("menuMode"))?1:0);panel.addView(menuMode);editorField(panel,menuText,"Texto del menú (vacío = catálogo automático)","menuText");menuText.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(4000)});}
   panel.addView(text("Vista previa de WhatsApp",16,INK,true));
   preview.setAdjustViewBounds(true);preview.setScaleType(ImageView.ScaleType.FIT_CENTER);
   preview.setContentDescription("Vista previa del menú");panel.addView(preview,new LinearLayout.LayoutParams(-1,dp(190)));
   panel.addView(messagePreview);panel.addView(imageStatus);
   menuMode.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener(){
    public void onItemSelected(android.widget.AdapterView<?> parent,View view,int index,long id){renderImage();}
    public void onNothingSelected(android.widget.AdapterView<?> parent){}
   });
   menuText.addTextChangedListener(new android.text.TextWatcher(){
    public void beforeTextChanged(CharSequence s,int start,int count,int after){}
    public void onTextChanged(CharSequence s,int start,int before,int count){updatePreviewText();}
    public void afterTextChanged(android.text.Editable value){}
   });
   if(!session.test||config.has("menuMode")){
    button(panel,"Seleccionar o reemplazar imagen",()->{
     Intent picker=new Intent(Intent.ACTION_GET_CONTENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE);
     try{startActivityForResult(picker,MENU_IMAGE_PICKER);}
     catch(android.content.ActivityNotFoundException e){imageStatus.setText("Galería no disponible");}
    });
    button(panel,"Eliminar imagen",()->{if(loading)return;image=null;imageEdited=true;if(config.has("menuMode"))menuMode.setSelection(0);renderImage();});
   }
   editorField(panel,welcome,"Mensaje de bienvenida","welcome");
   editorField(panel,deliveryQuestion,"Pregunta de domicilio o recogida","deliveryQuestion");
   editorField(panel,delivery,"Plantilla de domicilio","delivery");
   editorField(panel,pickup,"Plantilla de recogida","pickup");
   editorField(panel,farewell,"Mensaje de despedida","farewell");
   editorField(panel,transferInfo,"Datos públicos para transferencias (opcional)","transferInfo");
   transferInfo.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(1000)});
   panel.addView(text("Escribe únicamente cuenta, titular y medio de pago. Nunca contraseñas, claves ni PIN.",12,MUTED,false));
   if(!session.test)button(panel,"Restaurar mensajes predeterminados",()->{
    JSONObject defaults=config.optJSONObject("defaults");
    if(defaults==null)return;
    welcome.setText(defaults.optString("welcome"));deliveryQuestion.setText(defaults.optString("deliveryQuestion"));
    delivery.setText(defaults.optString("delivery"));pickup.setText(defaults.optString("pickup"));farewell.setText(defaults.optString("farewell"));
   });
   if(session.test&&!config.has("menuMode")){enabled.setEnabled(false);panel.addView(text("Modo TEST · consulta. Cambia a REAL para guardar.",13,MUTED,false));}
   dialog=new MaterialAlertDialogBuilder(MainActivity.this).setTitle("Menú automático").setView(scrollView)
    .setNegativeButton("Cerrar",null).setPositiveButton("Guardar",null).create();
   dialog.setOnDismissListener(d->{if(menuEditor==this)menuEditor=null;});
   dialog.show();
   dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
   dialog.getButton(-1).setEnabled(!session.test||config.has("menuMode"));
   dialog.getButton(-1).setOnClickListener(v->save());
   menuEditor=this;
   renderImage();
  }
  void editorField(LinearLayout panel,EditText input,String title,String property){
   input.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE);
   input.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(1500)});
   input.setMinLines(2);input.setMaxLines(7);input.setText(config.optString(property));input.setEnabled(!session.test||config.has("menuMode"));
   panel.addView(field(title,input));
  }
  void renderImage(){
   preview.setImageDrawable(null);
   boolean shown=image!=null&&(!config.has("menuMode")||menuMode.getSelectedItemPosition()!=0);
   preview.setVisibility(shown?View.VISIBLE:View.GONE);
   imageStatus.setText(image==null?"Sin imagen configurada":"Imagen del menú");
   updatePreviewText();
   if(!shown)return;
   byte[] bytes=android.util.Base64.decode(image,android.util.Base64.DEFAULT);
   android.graphics.BitmapFactory.Options options=new android.graphics.BitmapFactory.Options();
   options.inSampleSize=4;
   preview.setImageBitmap(android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.length,options));
  }
  void updatePreviewText(){
   String typed=menuText.getText().toString().trim();
   boolean imageOnly=menuMode.getSelectedItemPosition()==2&&image!=null;
   messagePreview.setText(imageOnly?"Si la imagen falla se enviará texto.":typed.isEmpty()?config.optString("catalogText","Catálogo automático"):typed);
  }
  void select(android.net.Uri uri){
   if(loading||!current(session))return;
   loading=true;dialog.getButton(-1).setEnabled(false);imageStatus.setText("Preparando imagen…");
   new Thread(()->{
    String encoded=null;
    try{encoded=encodeMenuImage(uri);}catch(Exception ignored){}
    final String result=encoded;
    runOnUiThread(()->{
     if(!current(session)||menuEditor!=this)return;
     loading=false;dialog.getButton(-1).setEnabled(true);
     if(result==null){imageStatus.setText("Imagen inválida. Selecciona otra.");return;}
     image=result;imageEdited=true;renderImage();
    });
   }).start();
  }
  void save(){
   if(loading||(session.test&&!config.has("menuMode"))||!current(session))return;
   for(EditText field:new EditText[]{welcome,deliveryQuestion,delivery,pickup,farewell}){
    if(field.getText().toString().trim().isEmpty()){field.setError("Escribe un mensaje");return;}
   }
   JSONObject payload=obj("revision",revision,"enabled",enabled.isChecked(),"welcome",welcome.getText().toString(),
    "deliveryQuestion",deliveryQuestion.getText().toString(),"delivery",delivery.getText().toString(),
    "pickup",pickup.getText().toString(),"farewell",farewell.getText().toString(),"transferInfo",transferInfo.getText().toString());
   if(config.has("menuMode")){String mode=new String[]{"text","both","image"}[menuMode.getSelectedItemPosition()];if(!mode.equals("text")&&image==null){imageStatus.setText("Selecciona una imagen primero");return;}try{payload.put("menuMode",mode);payload.put("menuText",menuText.getText().toString());}catch(JSONException e){throw new IllegalArgumentException(e);}}
   if(imageEdited)try{payload.put("image",image==null?JSONObject.NULL:image);}catch(JSONException e){throw new IllegalArgumentException(e);}
   loading=true;dialog.getButton(-1).setEnabled(false);
   new Thread(()->{
    String error=null;
    try{request("whatsapp-menu",payload,session);}catch(Exception e){error=e.getMessage();}
    final String result=error;
    runOnUiThread(()->{
     if(!current(session)||menuEditor!=this)return;
     loading=false;
     if(result==null){dialog.dismiss();Toast.makeText(MainActivity.this,"Menú guardado",Toast.LENGTH_SHORT).show();}
     else{dialog.getButton(-1).setEnabled(true);Toast.makeText(MainActivity.this,result,Toast.LENGTH_LONG).show();}
    });
   }).start();
  }
 }

 String encodeMenuImage(android.net.Uri uri)throws IOException{
  android.graphics.BitmapFactory.Options options=new android.graphics.BitmapFactory.Options();
  options.inJustDecodeBounds=true;
  try(InputStream in=getContentResolver().openInputStream(uri)){android.graphics.BitmapFactory.decodeStream(in,null,options);}
  if(options.outWidth<=0||options.outHeight<=0||options.outWidth>32000||options.outHeight>32000)throw new IOException("Imagen inválida");
  int max=Math.max(options.outWidth,options.outHeight);
  options.inJustDecodeBounds=false;
  options.inSampleSize=1;
  while(max/options.inSampleSize>1600)options.inSampleSize*=2;
  try(InputStream in=getContentResolver().openInputStream(uri)){
   android.graphics.Bitmap bitmap=android.graphics.BitmapFactory.decodeStream(in,null,options);
   if(bitmap==null)throw new IOException("Imagen inválida");
   try{
    ByteArrayOutputStream out=new ByteArrayOutputStream();
    if(!bitmap.compress(android.graphics.Bitmap.CompressFormat.JPEG,86,out)||out.size()>1024*1024)throw new IOException("Imagen demasiado grande");
    return android.util.Base64.encodeToString(out.toByteArray(),android.util.Base64.NO_WRAP);
   }finally{bitmap.recycle();}
  }
 }

 private String attentionStatus(JSONObject c){
  if(c.optBoolean("automated"))return "Atención automática";
  return "customer".equals(c.optString("assigned"))?"Atención pendiente":"Atención asignada";
 }

 private boolean validMapPoint(JSONObject point){if(point==null)return false;double lat=point.optDouble("lat",Double.NaN),lng=point.optDouble("lng",Double.NaN);return Double.isFinite(lat)&&Double.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180;}
 void openMapPoint(JSONObject point){if(!validMapPoint(point))return;try{startActivity(new Intent(Intent.ACTION_VIEW,android.net.Uri.parse("https://www.google.com/maps/search/?api=1&query="+point.optDouble("lat")+","+point.optDouble("lng"))));}catch(Exception e){Toast.makeText(this,"No hay aplicación para abrir Google Maps",Toast.LENGTH_LONG).show();}}
 void draftOperations(LinearLayout slot,JSONObject conversation,JSONObject draft){
  if(draft==null||!draft.optString("id").startsWith("d-"))return;
  String stage=draft.optString("stage");
  long revision=draft.optLong("stateRevision");
  String chatId=conversation.optString("id"),orderId=draft.optString("id");
  slot.setVisibility(View.VISIBLE);
  slot.addView(text("Solicitud · "+draft.optString("status"),15,INK,true));
  if("quote".equals(stage)){
   JSONObject point=draft.optJSONObject("coords");
   if(validMapPoint(point))button(slot,"Ver ubicación en Google Maps",()->openMapPoint(point));
   else slot.addView(text("Sin ubicación fija registrada · consulta al cliente.",13,MUTED,false));
   button(slot,"Cotizar domicilio",()->{
    EditText amount=new TextInputEditText(this);amount.setInputType(android.text.InputType.TYPE_CLASS_NUMBER);
    new MaterialAlertDialogBuilder(this).setTitle("Valor de domicilio").setView(field("COP",amount))
     .setNegativeButton("Cancelar",null).setPositiveButton("Enviar",(d,w)->{
      try{submitAssisted(obj("action","draftQuote","id",chatId,"orderId",orderId,"revision",revision,"value",Long.parseLong(amount.getText().toString())));}
      catch(NumberFormatException e){Toast.makeText(this,"Tarifa inválida",Toast.LENGTH_SHORT).show();}
     }).show();
   });
  }
  if("verify_transfer".equals(stage)){
   if(draft.optBoolean("hasProof"))button(slot,"Ver y ampliar comprobante",()->viewPaymentProof(orderId));
   else slot.addView(text("Archivo no disponible en TARS. Revisa el WhatsApp original.",13,MUTED,false));
   button(slot,"Verificar transferencia",()->confirm("Aprobar transferencia","Confirma que el dinero ingresó en el banco antes de registrar el pedido.",
    ()->submitAssisted(obj("action","draftProof","id",chatId,"orderId",orderId,"revision",revision,"value","approve"))));
   button(slot,"Pedir otro comprobante",()->submitAssisted(obj("action","draftProof","id",chatId,"orderId",orderId,"revision",revision,"value","reject")));
  }
 }

}
