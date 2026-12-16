package com.tars.pos;

import android.app.DatePickerDialog;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.text.TextUtils;
import android.util.LruCache;
import android.widget.*;
import androidx.appcompat.app.AlertDialog;
import com.google.android.material.dialog.MaterialAlertDialogBuilder;
import com.google.android.material.textfield.TextInputEditText;
import org.json.*;
import java.text.SimpleDateFormat;
import java.util.*;

final class PetAgendaPage extends InstallerPage {
    static final int BG=0xff101014, CARD=0xff1f1e28, LAVENDER=0xffc9baf5, MUTED=0xffb5b3bf, INK=0xfffafafa, MINT=0xffa8ddc0, EDGE=0xff3c3849;
    private final LinearLayout rows, days, fullCalendar;
    private boolean monthExpanded=false;
    private JSONObject dayCounts=new JSONObject();
    private final HorizontalScrollView dayScroll;
    private final TextView monthLabel, title, filterLabel, totalLabel, processLabel, readyLabel, requestLabel;
    private String date=day(new Date()), filter="confirmed", openId="";
    private JSONObject latest;
    private TextView inboxLink;
    private boolean pending, thumbnailBusy;
    private final LruCache<String,Bitmap> thumbnails=new LruCache<>(32);
    private final Map<String,Long> failedPhotos=new HashMap<>();
    private final Map<String,ImageView> photoViews=new LinkedHashMap<>();
    private final String[] states={"confirmed","upcoming","requests","in_service","completed","delivered","cancelled","expired","all"};
    private final String[] labels={"Confirmadas del día","Todas confirmadas","Solicitudes","En proceso","Listos","Entregadas","Canceladas","Vencidas","Historial del día"};
    private final Runnable poll=this::tick;
    PetAgendaPage(MainActivity activity){
        super(activity,"TARS Pet · Agenda",activity::closeInstallerPage);
        screen.setBackgroundColor(BG);
        TextView intro=label("Agenda",30,INK,true);intro.setPadding(0,d(4),0,d(3));body.addView(intro);
        body.addView(label(session.test?"Modo de pruebas":"Modo real",12,MUTED,false));
        LinearLayout management=new LinearLayout(activity);
        for(String name:new String[]{"Caja","Clientes","Inbox"}){
            TextView link=label(name,16,LAVENDER,true);link.setGravity(Gravity.CENTER);link.setPadding(0,d(14),0,d(14));link.setBackground(outline(CARD,EDGE,15));
            LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,-2,1);lp.setMargins(d(3),d(8),d(3),d(4));management.addView(link,lp);
            if(name.equals("Inbox"))inboxLink=link;
            link.setOnClickListener(v->{if(name.equals("Inbox")){PetInboxPage page=new PetInboxPage(activity);page.show();page.load();}else{PetManagementPage page=new PetManagementPage(activity,name.equals("Caja"));page.show();page.load();}});
        }
        body.addView(management);
        for(String action:new String[]{"Nueva cita","Atención inmediata"})add(body,PetUI.action(activity,action,"calendar",true,()->{PetManagementPage p=new PetManagementPage(activity,false,null,action);p.show();p.load();}),4,0);
        add(body,PetUI.action(activity,"Información del bot","more",false,()->{PetBotInfoPage p=new PetBotInfoPage(activity);p.show();p.load();}),4,0);
        LinearLayout calendar=activity.vertical();calendar.setPadding(d(10),d(8),d(10),d(10));calendar.setBackground(outline(CARD,EDGE,18));
        add(body,calendar,12,12);
        LinearLayout header=new LinearLayout(activity);header.setGravity(Gravity.CENTER_VERTICAL);
        TextView previous=arrow("‹","Mes anterior",()->moveMonth(-1)),next=arrow("›","Mes siguiente",()->moveMonth(1));
        header.addView(previous,new LinearLayout.LayoutParams(d(44),d(44)));
        monthLabel=label("",19,INK,true);monthLabel.setGravity(Gravity.CENTER);monthLabel.setSingleLine(true);monthLabel.setOnClickListener(v->{monthExpanded=!monthExpanded;renderCalendar(false);});monthLabel.setContentDescription("Ver calendario completo");
        header.addView(monthLabel,new LinearLayout.LayoutParams(0,d(44),1));header.addView(next,new LinearLayout.LayoutParams(d(44),d(44)));calendar.addView(header);
        dayScroll=new HorizontalScrollView(activity);dayScroll.setHorizontalScrollBarEnabled(false);dayScroll.setClipToPadding(false);
        days=new LinearLayout(activity);days.setPadding(0,d(8),0,0);dayScroll.addView(days);calendar.addView(dayScroll);
        TextView calendarToggle=label("Ver calendario completo  ▾",13,LAVENDER,true);calendarToggle.setGravity(Gravity.CENTER);calendarToggle.setMinHeight(d(44));calendarToggle.setBackground(outline(0xff262333,EDGE,18));calendarToggle.setOnClickListener(v->{monthExpanded=!monthExpanded;calendarToggle.setText(monthExpanded?"Ocultar calendario  ▴":"Ver calendario completo  ▾");renderCalendar(false);});add(calendar,calendarToggle,8,6);
        fullCalendar=activity.vertical();calendar.addView(fullCalendar);
        LinearLayout metrics=new LinearLayout(activity);metrics.setBaselineAligned(false);
        totalLabel=metric(metrics,"Confirmadas","upcoming",0);processLabel=metric(metrics,"En proceso","in_service",8);readyLabel=metric(metrics,"Listos","completed",8);add(body,metrics,0,10);
        add(body,label("Confirmadas y en proceso · todas las fechas. Toca una tarjeta para verlas.",12,MUTED,false),0,10);
        LinearLayout requestCard=new LinearLayout(activity);requestCard.setGravity(Gravity.CENTER_VERTICAL);requestCard.setPadding(d(14),d(12),d(14),d(12));requestCard.setBackground(outline(CARD,EDGE,17));
        LinearLayout requestText=activity.vertical();requestText.addView(label("Solicitudes pendientes",16,INK,true));add(requestText,label("Por valorar o por aceptar · todas las fechas",12,MUTED,false),5,0);requestCard.addView(requestText,new LinearLayout.LayoutParams(0,-2,1));requestLabel=label("—",28,LAVENDER,true);requestCard.addView(requestLabel);requestCard.setOnClickListener(v->setFilter("requests"));add(body,requestCard,0,16);
        LinearLayout heading=new LinearLayout(activity);heading.setGravity(Gravity.CENTER_VERTICAL);
        title=label("Citas de hoy",21,INK,true);heading.addView(title,new LinearLayout.LayoutParams(0,-2,1));
        filterLabel=label("Confirmadas  ▾",13,MUTED,true);filterLabel.setGravity(Gravity.CENTER);filterLabel.setPadding(d(10),d(9),d(10),d(9));filterLabel.setBackground(outline(CARD,EDGE,12));filterLabel.setOnClickListener(v->new MaterialAlertDialogBuilder(activity).setTitle("Estado de citas").setItems(labels,(dialog,i)->setFilter(states[i])).show());heading.addView(filterLabel);add(body,heading,0,10);
        status.setTextColor(MUTED);body.addView(status);rows=activity.vertical();body.addView(rows);
        LinearLayout utilities=new LinearLayout(activity);utilities.setGravity(Gravity.CENTER);
        TextView today=label("Hoy",14,LAVENDER,true),hours=label("Horarios y bot",14,LAVENDER,true),services=label("Servicios",14,LAVENDER,true);
        for(TextView item:new TextView[]{today,hours,services}){item.setGravity(Gravity.CENTER);item.setPadding(d(4),d(14),d(4),d(14));utilities.addView(item,new LinearLayout.LayoutParams(0,-2,1));}
        today.setOnClickListener(v->{setFilter("confirmed");select(day(new Date()),true);});hours.setOnClickListener(v->settings());services.setOnClickListener(v->services());add(body,utilities,8,0);
        renderCalendar(true);updateHeader();updateMetrics();
    }
    private int d(int n){return activity.dp(n);}
    private TextView label(String text,int size,int color,boolean bold){TextView t=activity.text(text,size,color,bold);t.setPadding(0,0,0,0);t.setIncludeFontPadding(false);return t;}
    private GradientDrawable outline(int fill,int stroke,int radius){GradientDrawable g=activity.bg(fill,radius);g.setStroke(d(1),stroke);return g;}
    private void add(LinearLayout parent,View view,int top,int bottom){LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.topMargin=d(top);p.bottomMargin=d(bottom);parent.addView(view,p);}
    private TextView arrow(String text,String description,Runnable click){TextView v=label(text,28,LAVENDER,true);v.setGravity(Gravity.CENTER);v.setBackground(outline(BG,EDGE,22));v.setContentDescription(description);v.setOnClickListener(w->click.run());return v;}
    private static final TimeZone ZONE=TimeZone.getTimeZone("America/Bogota");
    private static final Locale ES=new Locale("es","CO");
    private static String format(Date date,String pattern,Locale locale){SimpleDateFormat f=new SimpleDateFormat(pattern,locale);f.setTimeZone(ZONE);return f.format(date);}
    private static String day(Date date){return format(date,"yyyy-MM-dd",Locale.US);}
    private Calendar calendar(){Calendar c=Calendar.getInstance(ZONE);try{SimpleDateFormat f=new SimpleDateFormat("yyyy-MM-dd",Locale.US);f.setTimeZone(ZONE);f.setLenient(false);Date parsed=f.parse(date);if(parsed!=null)c.setTime(parsed);}catch(Exception ignored){}return c;}
    private static String capitalize(String x){return x.isEmpty()?x:x.substring(0,1).toUpperCase(ES)+x.substring(1);}
    private void pickDate(){Calendar c=calendar();new DatePickerDialog(activity,(v,y,m,dd)->select(String.format(Locale.US,"%04d-%02d-%02d",y,m+1,dd),true),c.get(Calendar.YEAR),c.get(Calendar.MONTH),c.get(Calendar.DAY_OF_MONTH)).show();}
    private void moveMonth(int step){Calendar c=calendar();c.set(Calendar.DAY_OF_MONTH,1);c.add(Calendar.MONTH,step);select(day(c.getTime()),true);}
    private void select(String next,boolean scrollTo){if(date.equals(next)){if(scrollTo)renderCalendar(true);return;}date=next;filter="all";if(!next.substring(0,7).equals(dayCounts.optString("_month")))dayCounts=new JSONObject();latest=null;openId="";rows.removeAllViews();photoViews.clear();status.setText("Consultando agenda…");updateMetrics();updateHeader();renderCalendar(scrollTo);load();}
    private void renderCalendar(boolean scrollTo){
        int previousScroll=dayScroll.getScrollX();days.removeAllViews();Calendar c=calendar();
        monthLabel.setText(capitalize(format(c.getTime(),"MMMM yyyy",ES)));
        c.set(Calendar.DAY_OF_MONTH,1);int count=c.getActualMaximum(Calendar.DAY_OF_MONTH);View chosen=null;
        String today=day(new Date());String[] weekdays={"Dom","Lun","Mar","Mié","Jue","Vie","Sáb"};
        for(int i=1;i<=count;i++,c.add(Calendar.DATE,1)){
            String key=day(c.getTime());boolean selected=key.equals(date);
            LinearLayout cell=activity.vertical();cell.setGravity(Gravity.CENTER);cell.setBackground(outline(selected?0xff302a43:BG,selected?LAVENDER:EDGE,13));
            TextView week=label(weekdays[c.get(Calendar.DAY_OF_WEEK)-1],13,selected?LAVENDER:MUTED,false);week.setGravity(Gravity.CENTER);week.setSingleLine(true);
            TextView number=label(String.valueOf(i),21,selected?LAVENDER:INK,true);number.setGravity(Gravity.CENTER);number.setSingleLine(true);
            cell.addView(week);LinearLayout.LayoutParams n=new LinearLayout.LayoutParams(-1,-2);n.topMargin=d(5);cell.addView(number,n);
            int booked=dayCounts.optInt(key);if(booked>0){TextView badge=label(String.valueOf(booked),11,BG,true);badge.setGravity(Gravity.CENTER);badge.setBackground(activity.bg(LAVENDER,10));cell.addView(badge,new LinearLayout.LayoutParams(d(24),d(20)));}
            cell.setContentDescription(format(c.getTime(),"EEEE d MMMM yyyy",ES)+(selected?", seleccionado":"")+(today.equals(key)?", hoy":""));cell.setSelected(selected);cell.setOnClickListener(v->select(key,false));
            LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(d(61),d(90));p.rightMargin=d(8);days.addView(cell,p);if(selected)chosen=cell;
        }
        renderFullCalendar();
        final View target=chosen;dayScroll.post(()->{if(scrollTo&&target!=null)dayScroll.scrollTo(Math.max(0,target.getLeft()-(dayScroll.getWidth()-target.getWidth())/2),0);else dayScroll.scrollTo(previousScroll,0);});
    }
    private void renderFullCalendar(){
        fullCalendar.removeAllViews();fullCalendar.setVisibility(monthExpanded?View.VISIBLE:View.GONE);if(!monthExpanded)return;
        LinearLayout header=new LinearLayout(activity);for(String name:new String[]{"Dom","Lun","Mar","Mié","Jue","Vie","Sáb"}){TextView t=label(name,11,MUTED,true);t.setGravity(Gravity.CENTER);header.addView(t,new LinearLayout.LayoutParams(0,d(25),1));}fullCalendar.addView(header);
        Calendar c=calendar();c.set(Calendar.DAY_OF_MONTH,1);int offset=c.get(Calendar.DAY_OF_WEEK)-1,count=c.getActualMaximum(Calendar.DAY_OF_MONTH);
        for(int w=0;w<(offset+count+6)/7;w++){LinearLayout line=new LinearLayout(activity);
            for(int col=0;col<7;col++){int n=w*7+col-offset+1;LinearLayout cell=activity.vertical();cell.setGravity(Gravity.CENTER);LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,d(55),1);lp.setMargins(d(2),d(2),d(2),d(2));line.addView(cell,lp);if(n<1||n>count)continue;
                c.set(Calendar.DAY_OF_MONTH,n);String key=day(c.getTime());int booked=dayCounts.optInt(key);boolean selected=date.equals(key);cell.setBackground(outline(selected?0xff302a43:CARD,selected?LAVENDER:0xff282733,11));
                TextView t=label(String.valueOf(n),15,selected?LAVENDER:INK,true);t.setGravity(Gravity.CENTER);t.setTextAlignment(View.TEXT_ALIGNMENT_CENTER);cell.addView(t,new LinearLayout.LayoutParams(-1,d(25)));TextView badge=label(booked>0?String.valueOf(booked):"",10,BG,true);badge.setGravity(Gravity.CENTER);badge.setTextAlignment(View.TEXT_ALIGNMENT_CENTER);if(booked>0)badge.setBackground(activity.bg(LAVENDER,9));LinearLayout.LayoutParams badgePosition=new LinearLayout.LayoutParams(d(22),d(17));badgePosition.gravity=Gravity.CENTER_HORIZONTAL;cell.addView(badge,badgePosition);
                cell.setContentDescription(key+", "+booked+" citas confirmadas");cell.setOnClickListener(v->{select(key,true);setFilter("all");});
            }fullCalendar.addView(line);
        }
    }
    private TextView metric(LinearLayout parent,String name,String state,int left){
        LinearLayout card=activity.vertical();card.setPadding(d(13),d(14),d(10),d(13));card.setGravity(Gravity.CENTER_VERTICAL);card.setBackground(activity.bg(CARD,17));
        TextView count=label("—",32,LAVENDER,true);card.addView(count);
        TextView caption=label(name,13,MUTED,false);caption.setSingleLine(true);caption.setEllipsize(TextUtils.TruncateAt.END);LinearLayout.LayoutParams cp=new LinearLayout.LayoutParams(-1,-2);cp.topMargin=d(9);card.addView(caption,cp);
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,d(104),1);p.leftMargin=d(left);parent.addView(card,p);card.setOnClickListener(v->setFilter(state));return count;
    }
    private void setFilter(String selected){filter=selected;openId="";updateHeader();if(latest!=null)display(latest);else load();}
    private void updateHeader(){String dayTitle=date.equals(day(new Date()))?"Citas de hoy":"Citas del "+format(calendar().getTime(),"d MMM",ES);title.setText("upcoming".equals(filter)?"Citas confirmadas · todas las fechas":"requests".equals(filter)?"Solicitudes pendientes":"in_service".equals(filter)?"En proceso":"completed".equals(filter)?"Listos del "+format(calendar().getTime(),"d MMM",ES):"all".equals(filter)?dayTitle:dayTitle);for(int i=0;i<states.length;i++)if(states[i].equals(filter))filterLabel.setText(labels[i]+"  ▾");}
    private void updateMetrics(){if(inboxLink!=null){int attention=latest==null?0:latest.optInt("attentionCount");inboxLink.setText(attention>0?"Inbox · "+attention:"Inbox");inboxLink.setTextColor(attention>0?0xffffcf88:LAVENDER);}JSONObject counts=latest==null?null:latest.optJSONObject("summary");totalLabel.setText(counts==null?"—":String.valueOf(counts.optInt("confirmed")));processLabel.setText(counts==null?"—":String.valueOf(counts.optInt("in_service")));readyLabel.setText(counts==null?"—":String.valueOf(counts.optInt("completed")));requestLabel.setText(counts==null?"—":String.valueOf(counts.optInt("requests")));if(latest!=null&&counts==null)status.setText("Actualiza el servidor PET para ver los totales globales y solicitudes.");}
    void start(){activity.timer.removeCallbacks(poll);activity.timer.post(poll);}
    private void tick(){if(!active())return;if(!requestInFlight())pending=false;if(activity.active)load();activity.timer.postDelayed(poll,5000);}
    private void load(){
        if(pending||!active())return;
        final String requested=date;pending=true;
        if(!call("pet-agenda",activity.obj("action","list","date",requested,"filter","all","revision",latest==null?"":latest.optString("revision")),value->{
            pending=false;if(!date.equals(requested)){load();return;}
            if(value==null)return;
            if(value.optBoolean("unchanged")){queueThumbnails();return;}
            if(latest!=null&&MainActivity.sameJson(latest,value,true)){queueThumbnails();return;}
            JSONObject old=latest;latest=value;JSONObject counts=value.optJSONObject("confirmedByDate");JSONObject nextCounts=counts==null?new JSONObject():counts;try{nextCounts=new JSONObject(nextCounts.toString());nextCounts.put("_month",date.substring(0,7));}catch(Exception ignored){}if(!MainActivity.sameJson(dayCounts,nextCounts,false)){dayCounts=nextCounts;renderCalendar(false);}if(old==null||!MainActivity.sameJson(old,value,true))display(value);
        }))pending=false;
    }
    private String statusText(JSONObject a){String state=a.optString("status");return "in_service".equals(state)?"En servicio":"completed".equals(state)?"Lista para recoger":a.optString("label");}
    private int statusColor(JSONObject a){switch(a.optString("status")){case "confirmed":case "completed":case "delivered":return MINT;case "in_service":return 0xff9dc9ff;case "cancelled":return 0xfff1a5b3;case "review":return 0xffffcf88;case "quoted":return LAVENDER;default:return MUTED;}}
    private TextView stateChip(JSONObject a){
        String state=a.optString("status"),glyph="confirmed".equals(state)||"completed".equals(state)||"delivered".equals(state)?"✓":"in_service".equals(state)?"◷":"cancelled".equals(state)?"×":"quoted".equals(state)?"↗":"◷";
        int ink=statusColor(a),fill="confirmed".equals(state)||"completed".equals(state)||"delivered".equals(state)?0xff19332d:"in_service".equals(state)?0xff1b3046:"cancelled".equals(state)?0xff39232f:"review".equals(state)?0xff392e21:"quoted".equals(state)?0xff2d2745:0xff2d2c34;
        TextView v=label(glyph+"  "+statusText(a),12,ink,true);v.setGravity(Gravity.CENTER);v.setPadding(d(9),d(4),d(9),d(4));v.setBackground(outline(fill,(ink&0x00ffffff)|0x66000000,20));v.setMaxLines(2);return v;
    }
    private void display(JSONObject value){
        updateMetrics();rows.removeAllViews();photoViews.clear();JSONArray list=value.optJSONArray("upcoming".equals(filter)?"confirmedAppointments":"requests".equals(filter)?"pendingAppointments":"in_service".equals(filter)?"inServiceAppointments":"appointments");int shown=0;
        if(list!=null)for(int i=0;i<list.length();i++){
            JSONObject a=list.optJSONObject(i);if(a==null||(!"all".equals(filter)&&!"requests".equals(filter)&&!"upcoming".equals(filter)&&!filter.equals(a.optString("status"))))continue;shown++;
            final String id=a.optString("id");
            LinearLayout card=activity.vertical();card.setPadding(d(13),d(13),d(13),d(13));card.setBackground(activity.bg(CARD,17));add(rows,card,0,11);
            LinearLayout row=activity.vertical();card.addView(row);
            LinearLayout top=new LinearLayout(activity);top.setGravity(Gravity.CENTER_VERTICAL);row.addView(top);
            String species=a.optString("species");
            ImageView avatar=PetUI.image(activity,species,"cat".equals(species)?0xfffcda92:PetUI.ACCENT);avatar.setPadding(d(14),d(14),d(14),d(14));avatar.setBackground(activity.bg("cat".equals(species)?0xff392e21:0xff302a43,15));
            LinearLayout.LayoutParams av=new LinearLayout.LayoutParams(d(66),d(68));av.rightMargin=d(12);top.addView(avatar,av);
            LinearLayout copy=activity.vertical();top.addView(copy,new LinearLayout.LayoutParams(0,-2,1));
            copy.addView(label(a.optString("pet"),20,INK,true));add(copy,label(a.optString("service"),14,LAVENDER,true),4,0);
            add(copy,label(a.optString("owner"),13,MUTED,false),4,0);add(copy,label(PetUI.phone(a.optString("phone")),12,MUTED,false),3,0);
            TextView chevron=label(openId.equals(id)?"⌄":"›",24,MUTED,false);chevron.setGravity(Gravity.CENTER);top.addView(chevron,new LinearLayout.LayoutParams(d(20),d(44)));
            final boolean expanded=openId.equals(id);
            LinearLayout strip=new LinearLayout(activity);strip.setGravity(Gravity.CENTER_VERTICAL);strip.setPadding(d(12),d(10),d(12),d(10));strip.setBackground(activity.bg(BG,14));
            LinearLayout summary=activity.vertical();strip.addView(summary,new LinearLayout.LayoutParams(0,-2,1));summary.addView(label(a.optString("hour")+" – "+a.optString("endHour"),15,MUTED,true));add(summary,label(a.isNull("price")?"Por valorar":PetUI.cop(a.optLong("price")),26,MINT,true),5,0);
            String state=a.optString("status");String symbol="confirmed".equals(state)?"calendar":"completed".equals(state)?"check":"delivered".equals(state)?"delivered":"cancelled".equals(state)?"cancel":"quoted".equals(state)?"send":"clock";
            ImageView badge=PetUI.image(activity,symbol,statusColor(a));badge.setPadding(d(10),d(10),d(10),d(10));badge.setBackground(activity.bg((statusColor(a)&0x00ffffff)|0x24000000,24));badge.setContentDescription(statusText(a));strip.addView(badge,new LinearLayout.LayoutParams(d(46),d(46)));
            if(!expanded)add(row,strip,10,0);
            row.setOnClickListener(v->{if(expanded){openId="";display(value);}else{strip.animate().alpha(0f).setDuration(150).withEndAction(()->{if(active()){openId=id;display(value);}}).start();}});row.setContentDescription(a.optString("pet")+", "+a.optString("hour")+", "+statusText(a)+", ver detalle");
            if(expanded){int before=card.getChildCount();details(card,a);for(int j=before;j<card.getChildCount();j++){View child=card.getChildAt(j);child.setAlpha(0f);child.animate().alpha(1f).setDuration(180).start();}}
        }
        if(shown==0){TextView empty=label("requests".equals(filter)?"No hay solicitudes pendientes.":"in_service".equals(filter)?"No hay mascotas en proceso.":"upcoming".equals(filter)?"No hay citas confirmadas.":"No hay citas para esta fecha y filtro. Toca Confirmadas para ver todas.",15,MUTED,false);empty.setGravity(Gravity.CENTER);empty.setPadding(d(12),d(26),d(12),d(26));empty.setBackground(activity.bg(CARD,17));add(rows,empty,0,10);}
    }
    private void details(LinearLayout card,JSONObject a){
        View divider=new View(activity);divider.setBackgroundColor(EDGE);LinearLayout.LayoutParams line=new LinearLayout.LayoutParams(-1,d(1));line.topMargin=d(12);line.bottomMargin=d(12);card.addView(divider,line);
        LinearLayout heading=new LinearLayout(activity);heading.setGravity(Gravity.CENTER_VERTICAL);heading.addView(label(a.optString("hour")+" – "+a.optString("endHour"),15,INK,true),new LinearLayout.LayoutParams(0,-2,1));heading.addView(stateChip(a));card.addView(heading);add(card,label(a.optString("date"),12,MUTED,false),6,0);
        TextView code=label(a.optString("appointmentCode",a.optString("id")),13,MUTED,true);code.setTextIsSelectable(true);add(card,code,6,0);
        add(card,label("Tamaño: "+a.optString("size")+" · Sexo: "+PetUI.sexLabel(a.optString("sex"))+"\nObservaciones: "+a.optString("observations"),14,INK,false),7,0);
        add(card,label(a.isNull("price")?"Precio pendiente":(a.optBoolean("priceFinal")||"completed".equals(a.optString("status"))||"delivered".equals(a.optString("status"))?"Precio final: ":"Valor estimado: ")+PetUI.cop(a.optLong("price"))+" COP",16,LAVENDER,true),7,10);
        JSONArray notices=a.optJSONArray("notifications");if(notices!=null&&notices.length()>0){TextView history=label("↗  Historial de avisos · "+notices.length(),12,MUTED,true);history.setPadding(d(8),d(10),d(8),d(10));history.setMinHeight(d(44));history.setOnClickListener(v->{StringBuilder lines=new StringBuilder();for(int n=0;n<notices.length();n++){JSONObject x=notices.optJSONObject(n);if(x!=null)lines.append(x.optString("type")).append(" · ").append(x.optString("state")).append("\\n");}new MaterialAlertDialogBuilder(activity).setTitle("Historial de avisos").setMessage(lines.toString()).setPositiveButton("Cerrar",null).show();});card.addView(history);}
        LinearLayout tools=actionRow(card);if(a.optBoolean("hasPhoto"))actionButton(tools,"Ver foto",false,false,()->photo(a));
        String state=a.optString("status");
        if("review".equals(state))actionButton(card,"Valorar y cotizar",true,false,()->quote(a));
        JSONObject proposal=a.optJSONObject("rebookProposal");if(proposal!=null)add(card,label("Esperando respuesta del cliente · "+proposal.optString("date")+" "+proposal.optString("hour")+"\n"+proposal.optString("reason"),13,LAVENDER,false),4,8);
        if("confirmed".equals(state)&&a.optString("groupId").isEmpty())actionButton(tools,"Reagendar",false,false,()->rebook(a));
        if("confirmed".equals(state)||"in_service".equals(state))actionButton(card,"Ajustar precio final",false,false,()->finalPrice(a));
        if("confirmed".equals(state))actionButton(card,"Iniciar servicio",true,false,()->confirmState(a,"in_service"));
        if("in_service".equals(state))actionButton(card,"Marcar lista para recoger",true,false,()->confirmState(a,"completed"));
        if("completed".equals(state))actionButton(card,"Entregar y cobrar",true,false,()->{PetManagementPage page=new PetManagementPage(activity,true,a.optJSONObject("payment")==null?a:null);page.show();page.load();});
        if("completed".equals(state)||"delivered".equals(state)){
            String print=a.optString("printStatus");boolean copy="sent".equals(print)||"uncertain".equals(print);
            add(card,label("sending".equals(print)?"Impresión en curso":"uncertain".equals(print)?"Impresión no confirmada · revisa el papel":"sent".equals(print)?"Comprobante enviado a USB":"Comprobante de servicio · pago no registrado",12,MUTED,false),5,5);
            if(!"sending".equals(print))activity.button(card,copy?"Imprimir copia":"Imprimir comprobante",()->activity.confirm(copy?"Confirmar copia":"Imprimir comprobante",copy?"Comprueba el papel antes de imprimir una copia.":"Se enviará un comprobante por el precio acordado. No registra un pago.",()->mutate(activity.obj("action","print","id",a.optString("id"),"confirmCopy",copy))));
        }
        if(Arrays.asList("review","quoted","confirmed").contains(state))actionButton(card,"Cancelar cita",false,true,()->activity.confirm("Cancelar cita","El turno se liberará y se notificará al cliente cuando el bot esté conectado.",()->mutate(activity.obj("action","cancel","id",a.optString("id")))));
    }
    private void queueThumbnails(){
        if(thumbnailBusy||pending||!active()||!activity.active)return;
        final long now=System.currentTimeMillis();String candidate=null;
        int inspected=0;for(String id:photoViews.keySet()){if(++inspected>24)break;Long failed=failedPhotos.get(id);if(thumbnails.get(id)==null&&(failed==null||now-failed>60000)){candidate=id;break;}}
        if(candidate==null)return;final String id=candidate;thumbnailBusy=true;
        new Thread(()->{Bitmap decoded=null;try{
            JSONObject result=activity.request("pet-agenda",activity.obj("action","photo","id",id),session);
            byte[] bytes=android.util.Base64.decode(result.optString("image"),0);BitmapFactory.Options opt=new BitmapFactory.Options();opt.inJustDecodeBounds=true;BitmapFactory.decodeByteArray(bytes,0,bytes.length,opt);int sample=1;while(Math.max(opt.outWidth,opt.outHeight)/sample>256)sample*=2;opt.inSampleSize=sample;opt.inJustDecodeBounds=false;decoded=BitmapFactory.decodeByteArray(bytes,0,bytes.length,opt);
        }catch(Exception ignored){}final Bitmap image=decoded;activity.runOnUiThread(()->{thumbnailBusy=false;if(!active())return;if(image==null)failedPhotos.put(id,System.currentTimeMillis());else{thumbnails.put(id,image);ImageView v=photoViews.get(id);if(v!=null)v.setImageBitmap(image);}activity.timer.postDelayed(this::queueThumbnails,180);});},"tars-pet-thumbnail").start();
    }
    private void photo(JSONObject a){
        if(pending)return;
        pending=true;
        if(!call("pet-agenda",activity.obj("action","photo","id",a.optString("id")),result->{
            pending=false;if(result==null)return;
            try{byte[] b=android.util.Base64.decode(result.optString("image"),0);BitmapFactory.Options o=new BitmapFactory.Options();o.inJustDecodeBounds=true;BitmapFactory.decodeByteArray(b,0,b.length,o);o.inSampleSize=Math.max(1,Math.max(o.outWidth,o.outHeight)/1200);o.inJustDecodeBounds=false;Bitmap image=BitmapFactory.decodeByteArray(b,0,b.length,o);if(image==null)throw new IllegalArgumentException();ImageView view=new ImageView(activity);view.setImageBitmap(image);view.setAdjustViewBounds(true);new MaterialAlertDialogBuilder(activity).setTitle(a.optString("pet")).setView(view).setPositiveButton("Cerrar",null).show();}
            catch(Exception e){status.setText("Foto no disponible");}
        }))pending=false;
    }
    private EditText field(LinearLayout panel,String label,String value,boolean numeric){
        EditText edit=new TextInputEditText(activity);edit.setSingleLine(true);edit.setText(value);if(numeric)edit.setInputType(android.text.InputType.TYPE_CLASS_NUMBER);panel.addView(activity.field(label,edit));return edit;
    }
    private LinearLayout actionRow(LinearLayout card){LinearLayout row=new LinearLayout(activity);row.setGravity(Gravity.CENTER_VERTICAL);card.addView(row,new LinearLayout.LayoutParams(-1,-2));return row;}
    private void actionButton(LinearLayout card,String text,boolean primary,boolean danger,Runnable action){
        int ink=primary?MINT:danger?0xfff1a5b3:LAVENDER,fill=primary?0xff19332d:danger?0xff39232f:0xff2d2745;
        String icon=danger?"×":primary?"✓":text.startsWith("Ver")?"▧":text.startsWith("Reagendar")?"↻":"$";
        TextView b=label(icon+"  "+text,13,ink,true);b.setGravity(Gravity.CENTER);b.setTextAlignment(View.TEXT_ALIGNMENT_CENTER);b.setMinHeight(d(44));b.setPadding(d(9),d(5),d(9),d(5));b.setBackground(new android.graphics.drawable.RippleDrawable(android.content.res.ColorStateList.valueOf(0x22ffffff),outline(fill,0xff514862,24),null));b.setClickable(true);b.setFocusable(true);b.setOnClickListener(v->action.run());b.setContentDescription(text);
        LinearLayout.LayoutParams p=card.getOrientation()==LinearLayout.HORIZONTAL?new LinearLayout.LayoutParams(0,-2,1):new LinearLayout.LayoutParams(-1,-2);p.setMargins(d(2),d(3),d(2),d(3));card.addView(b,p);
    }
    private void rebook(JSONObject a){
        Calendar c=calendar();try{c.setTimeInMillis(a.optLong("start"));}catch(Exception ignored){}
        new DatePickerDialog(activity,(v,y,m,dd)->{
            String target=String.format(Locale.US,"%04d-%02d-%02d",y,m+1,dd);
            call("pet-agenda",activity.obj("action","rescheduleSlots","id",a.optString("id"),"date",target),result->{
                if(result==null)return;if(result.optInt("availabilityVersion")!=2){new MaterialAlertDialogBuilder(activity).setTitle("Actualiza el servidor PET").setMessage("Se requiere la nueva validación de horarios para reagendar sin conflictos.").setPositiveButton("Cerrar",null).show();return;}JSONArray rawSlots=result.optJSONArray("slots");JSONArray slots=new JSONArray();if(rawSlots!=null)for(int n=0;n<rawSlots.length();n++){String h=rawSlots.optString(n);if(!h.equals(a.optString("hour"))&&!h.equals(result.optString("originalHour")))slots.put(h);}if(slots.length()==0){new MaterialAlertDialogBuilder(activity).setTitle("Sin cupos").setMessage("El horario anterior se conserva. Elige otra fecha.").setPositiveButton("Elegir fecha",(d,w)->rebook(a)).setNegativeButton("Cerrar",null).show();return;}
                String[] hours=new String[slots.length()];for(int i=0;i<hours.length;i++)hours[i]=slots.optString(i);
                new MaterialAlertDialogBuilder(activity).setTitle("Horario · "+target).setItems(hours,(d,i)->{
                    LinearLayout panel=activity.vertical();panel.setPadding(d(16),d(8),d(16),d(8));panel.addView(label("La cita anterior seguirá vigente hasta que el cliente acepte por WhatsApp.",14,MUTED,false));
                    EditText reason=field(panel,"Motivo del cambio","",false);
                    AlertDialog dialog=new MaterialAlertDialogBuilder(activity).setTitle("Proponer "+target+" · "+hours[i]).setView(panel).setNegativeButton("Cancelar",null).setPositiveButton("Enviar por WhatsApp",null).create();dialog.show();
                    dialog.getButton(-1).setOnClickListener(v2->{String why=reason.getText().toString().trim();if(why.isEmpty()){reason.setError("Indica el motivo");return;}if(requestInFlight()){reason.setError("Consulta en curso; vuelve a pulsar");return;}dialog.dismiss();mutate(activity.obj("action","proposeReschedule","id",a.optString("id"),"date",target,"hour",hours[i],"expectedStart",result.optLong("expectedStart"),"reason",why));});
                }).show();
            });
        },c.get(Calendar.YEAR),c.get(Calendar.MONTH),c.get(Calendar.DAY_OF_MONTH)).show();
    }
    private void finalPrice(JSONObject a){
        LinearLayout panel=activity.vertical();
        panel.addView(activity.text("Informa el valor definitivo al cliente y obtén su aprobación antes de guardarlo.",14,activity.MUTED,false));
        EditText price=field(panel,"Precio definitivo COP",a.optString("price",""),true);
        AlertDialog dialog=new MaterialAlertDialogBuilder(activity).setTitle("Precio final · "+a.optString("pet")).setView(panel).setNegativeButton("Cancelar",null).setPositiveButton("Cliente acepta",null).create();dialog.show();
        dialog.getButton(-1).setOnClickListener(v->{try{int p=Integer.parseInt(price.getText().toString());if(p<0||p>10000000)throw new IllegalArgumentException();if(pending)return;dialog.dismiss();mutate(activity.obj("action","finalPrice","id",a.optString("id"),"price",p,"customerAgreed",true));}catch(Exception e){price.setError("Revisa el precio");}});
    }
    private void quote(JSONObject a){
        LinearLayout panel=activity.vertical();panel.setPadding(activity.dp(20),activity.dp(8),activity.dp(20),activity.dp(8));
        panel.addView(activity.text("Revisa primero la foto, tamaño, servicio y observaciones. El cliente acepta una estimación. Confirma el precio definitivo después de valorar presencialmente.",14,activity.MUTED,false));
        EditText price=field(panel,"Precio en COP","",true),minutes=field(panel,"Duración en minutos",a.optString("minutes","90"),true);
        AlertDialog d=new MaterialAlertDialogBuilder(activity).setTitle("Cotizar "+a.optString("pet")).setView(panel).setNegativeButton("Cancelar",null).setPositiveButton("Enviar cotización",null).create();d.show();
        d.getButton(-1).setOnClickListener(v->{try{int p=Integer.parseInt(price.getText().toString()),m=Integer.parseInt(minutes.getText().toString());if(p<0||p>10000000||m<15||m>360)throw new IllegalArgumentException();if(pending){status.setText("Espera la consulta actual");return;}d.dismiss();mutate(activity.obj("action","quote","id",a.optString("id"),"price",p,"minutes",m));}catch(Exception e){price.setError("Revisa precio y duración");}});
    }
    private void confirmState(JSONObject a,String state){activity.confirm("Actualizar cita","Confirma el estado del servicio.",()->mutate(activity.obj("action","state","id",a.optString("id"),"status",state)));}
    private void settings(){
        JSONObject s=latest==null?null:latest.optJSONObject("settings");if(s==null)return;
        LinearLayout panel=activity.vertical();panel.setPadding(activity.dp(20),activity.dp(8),activity.dp(20),activity.dp(8));
        Switch enabled=new Switch(activity);enabled.setText("Bot activo");enabled.setTextColor(activity.INK);enabled.setChecked(s.optBoolean("enabled"));panel.addView(enabled);
        EditText open=field(panel,"Apertura HH:MM",s.optString("open"),false),close=field(panel,"Cierre HH:MM",s.optString("close"),false),reminder=field(panel,"Recordatorio HH:MM",s.optString("reminder"),false);
        panel.addView(activity.text("Días activos (1=lunes, 7=domingo)",13,activity.MUTED,false));
        StringBuilder days=new StringBuilder();JSONArray old=s.optJSONArray("weekdays");if(old!=null)for(int i=0;i<old.length();i++){if(i>0)days.append(",");int day=old.optInt(i);days.append(day==0?7:day);}
        EditText weekdays=field(panel,"Días separados por coma",days.toString(),false);
        AlertDialog d=new MaterialAlertDialogBuilder(activity).setTitle("Horarios y recordatorios").setView(panel).setNegativeButton("Cancelar",null).setPositiveButton("Guardar",null).create();d.show();
        d.getButton(-1).setOnClickListener(v->{try{JSONObject next=new JSONObject(s.toString());next.put("enabled",enabled.isChecked());next.put("open",open.getText().toString());next.put("close",close.getText().toString());next.put("reminder",reminder.getText().toString());JSONArray a=new JSONArray();for(String x:weekdays.getText().toString().split(",")){int day=Integer.parseInt(x.trim());if(day<1||day>7)throw new IllegalArgumentException();a.put(day%7);}next.put("weekdays",a);if(pending)return;d.dismiss();mutate(activity.obj("action","settings","settings",next));}catch(Exception e){weekdays.setError("Revisa los días");}});
    }
    private void services(){
        JSONObject s=latest==null?null:latest.optJSONObject("settings");if(s==null)return;
        LinearLayout panel=activity.vertical();panel.setPadding(activity.dp(20),activity.dp(8),activity.dp(20),activity.dp(8));
        panel.addView(activity.text("Un servicio por línea: nombre | minutos. Ejemplo: Baño | 60. Los precios se definen tras valorar cada mascota.",14,activity.MUTED,false));
        EditText editor=new TextInputEditText(activity);editor.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE);editor.setMinLines(4);
        StringBuilder lines=new StringBuilder();JSONArray list=s.optJSONArray("services");if(list!=null)for(int i=0;i<list.length();i++){JSONObject x=list.optJSONObject(i);if(x!=null){if(lines.length()>0)lines.append('\n');lines.append(x.optString("name")).append(" | ").append(x.optInt("minutes"));}}
        editor.setText(lines.toString());panel.addView(activity.field("Servicios",editor));
        AlertDialog d=new MaterialAlertDialogBuilder(activity).setTitle("Servicios de la peluquería").setView(panel).setNegativeButton("Cancelar",null).setPositiveButton("Guardar",null).create();d.show();
        d.getButton(-1).setOnClickListener(v->{try{JSONArray services=new JSONArray();Set<String> names=new HashSet<>();for(String line:editor.getText().toString().split("\n")){if(line.trim().isEmpty())continue;String[] parts=line.split("\\|",-1);if(parts.length!=2)throw new IllegalArgumentException();String name=parts[0].trim();int minutes=Integer.parseInt(parts[1].trim());if(name.length()<2||name.length()>60||minutes<15||minutes>360||!names.add(name.toLowerCase(Locale.ROOT)))throw new IllegalArgumentException();services.put(activity.obj("name",name,"minutes",minutes));}if(services.length()<1||services.length()>20)throw new IllegalArgumentException();if(pending)return;JSONObject updated=new JSONObject(s.toString());updated.put("services",services);d.dismiss();mutate(activity.obj("action","settings","settings",updated));}catch(Exception e){editor.setError("Revisa nombres y duración (15–360 min)");}});
    }
    private void mutate(JSONObject body){
        if(pending){status.setText("Espera la consulta en curso");return;}
        pending=true;
        if(!call("pet-agenda",body,value->{pending=false;if(value!=null){latest=null;Toast.makeText(activity,value.optString("message"),Toast.LENGTH_LONG).show();load();}}))pending=false;
    }
}
