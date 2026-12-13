package com.tars.pos;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
public final class InboxBootReceiver extends BroadcastReceiver {
 @Override public void onReceive(Context c, Intent i) {
  if(!Intent.ACTION_BOOT_COMPLETED.equals(i.getAction()))return;
  if(!c.getSharedPreferences("inbox_lifecycle",0).getBoolean("enabled",false))return;
  android.content.SharedPreferences p=c.getSharedPreferences(MainActivity.class.getName(),0);
  if(ServerEndpoint.parse(p.getString("pilotHost","127.0.0.1"),p.getString("privatePin",""))==null||!ConnectionSecrets.read(p).matches("[a-f0-9]{64}"))return;
  if(Build.VERSION.SDK_INT>=33&&c.checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=android.content.pm.PackageManager.PERMISSION_GRANTED)return;
  try {Intent service=new Intent(c,InboxService.class);if(Build.VERSION.SDK_INT>=26)c.startForegroundService(service);else c.startService(service);}
  catch(RuntimeException e){c.getSharedPreferences("inbox_diagnostic",0).edit().putString("status","Inicio tras reinicio bloqueado: "+e.getClass().getSimpleName()).apply();}
 }
}
