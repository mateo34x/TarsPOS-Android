package com.tars.pos;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.res.ColorStateList;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.view.Gravity;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import com.google.android.material.button.MaterialButton;
import com.google.android.material.card.MaterialCardView;
import java.net.Inet4Address;
import java.util.ArrayList;

/** Reads local Wi-Fi link addresses only; does not request location or contact a server. */
final class LocalNetworkCard extends MaterialCardView {
    private final MainActivity activity;
    private final boolean includeURL;
    private final TextView ipText,urlText,summary;
    private final MaterialButton copyIP,copyURL;
    private String currentIP="";
    private final Runnable tick=new Runnable(){public void run(){if(isShown()&&getWindowVisibility()==VISIBLE)update();if(isAttachedToWindow())postDelayed(this,5000);}};
    LocalNetworkCard(MainActivity activity,boolean includeURL){
        super(activity);this.activity=activity;this.includeURL=includeURL;
        setRadius(activity.dp(24));setCardBackgroundColor(activity.PANEL);setCardElevation(0);setStrokeWidth(activity.dp(1));setStrokeColor(0xff30313D);
        LinearLayout content=activity.vertical();content.setPadding(activity.dp(16),activity.dp(14),activity.dp(16),activity.dp(14));
        LinearLayout title=new LinearLayout(activity);title.setGravity(Gravity.CENTER_VERTICAL);
        title.addView(activity.glyph(R.drawable.ic_nav_wifi,activity.PALE),new LinearLayout.LayoutParams(activity.dp(24),activity.dp(24)));
        TextView label=activity.text("Red local del Android",16,activity.INK,true);label.setPadding(activity.dp(10),0,0,0);title.addView(label,new LinearLayout.LayoutParams(0,-2,1));content.addView(title);
        content.addView(activity.text("IP privada Wi-Fi",12,activity.MUTED,false));
        LinearLayout ipRow=new LinearLayout(activity);ipRow.setGravity(Gravity.CENTER_VERTICAL);
        ipText=activity.text("Detectando…",22,activity.PALE,true);ipText.setTextIsSelectable(true);ipRow.addView(ipText,new LinearLayout.LayoutParams(0,-2,1));
        copyIP=copyButton("Copiar IP",false);ipRow.addView(copyIP);content.addView(ipRow);
        summary=activity.text("",13,activity.MUTED,false);content.addView(summary);
        if(includeURL){
            content.addView(activity.text("URL HTTPS prevista del Android",12,activity.MUTED,false));
            urlText=activity.text("",14,activity.INK,true);urlText.setTextIsSelectable(true);content.addView(urlText);
            copyURL=copyButton("Copiar URL",true);content.addView(copyURL,new LinearLayout.LayoutParams(-1,-2));
        }else{urlText=null;copyURL=null;}
        addView(content,new android.widget.FrameLayout.LayoutParams(-1,-2));
        update();
    }
    private MaterialButton copyButton(String label,boolean url){
        MaterialButton b=activity.control(label,()->copy(url));
        b.setBackgroundTintList(ColorStateList.valueOf(0xff302844));b.setTextColor(activity.PALE);
        b.setIconResource(R.drawable.ic_nav_copy);b.setIconTint(ColorStateList.valueOf(activity.PALE));b.setIconSize(activity.dp(18));
        b.setTextSize(12);b.setMinHeight(activity.dp(44));b.setMinimumWidth(0);b.setMinWidth(0);
        return b;
    }
    @SuppressWarnings("deprecation")
    private String detect(){return detectWifiIP(activity);}
    static String detectWifiIP(MainActivity activity){
        ArrayList<String> addresses=new ArrayList<>();
        try{
            ConnectivityManager cm=(ConnectivityManager)activity.getSystemService(Context.CONNECTIVITY_SERVICE);
            if(cm==null)return "";
            for(Network network:cm.getAllNetworks()){
                NetworkCapabilities cap=cm.getNetworkCapabilities(network);
                if(cap==null||!cap.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)||cap.hasTransport(NetworkCapabilities.TRANSPORT_VPN))continue;
                LinkProperties link=cm.getLinkProperties(network);if(link==null)continue;
                for(LinkAddress address:link.getLinkAddresses())if(address.getAddress() instanceof Inet4Address)addresses.add(address.getAddress().getHostAddress());
            }
        }catch(RuntimeException e){return "";}
        return PrivateWifiAddress.single(addresses);
    }
    private void update(){
        currentIP=detect();
        boolean available=!currentIP.isEmpty();
        activity.setTextIfChanged(ipText,available?currentIP:"No disponible");
        copyIP.setEnabled(available);
        String hint=available?(activity.dashboardAuthenticated&&"127.0.0.1".equals(activity.serverHost)?"Servidor local autenticado. Usa esta IP para preparar el negocio en Central.":"Si este Android aloja el POS, usa su IP para preparar el negocio en Central."):"Conecta el Android a Wi-Fi con una IPv4 privada. No se usará la IP móvil o VPN.";
        activity.setTextIfChanged(summary,hint);
        if(includeURL){
            activity.setTextIfChanged(urlText,available?PrivateWifiAddress.httpsURL(currentIP):"Pendiente de IP");
            copyURL.setEnabled(available);
        }
    }
    private void copy(boolean url){
        update();
        if(currentIP.isEmpty()){Toast.makeText(activity,"IP Wi-Fi no disponible",Toast.LENGTH_SHORT).show();return;}
        ClipboardManager clipboard=(ClipboardManager)activity.getSystemService(Context.CLIPBOARD_SERVICE);
        if(clipboard!=null){clipboard.setPrimaryClip(ClipData.newPlainText(url?"TARS URL prevista":"TARS IP privada",url?PrivateWifiAddress.httpsURL(currentIP):currentIP));Toast.makeText(activity,url?"URL copiada":"IP privada copiada",Toast.LENGTH_SHORT).show();}
    }
    @Override protected void onAttachedToWindow(){super.onAttachedToWindow();removeCallbacks(tick);post(tick);}
    @Override protected void onDetachedFromWindow(){removeCallbacks(tick);super.onDetachedFromWindow();}
    @Override protected void onVisibilityChanged(android.view.View changedView,int visibility){super.onVisibilityChanged(changedView,visibility);if(activity!=null&&visibility==VISIBLE&&isAttachedToWindow())update();}
}
