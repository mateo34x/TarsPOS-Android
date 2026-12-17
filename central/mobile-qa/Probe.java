package com.tars.pos;
import java.nio.file.*;
import javax.net.ssl.*;
import okhttp3.*;
public class Probe{
 public static void main(String[] args)throws Exception{
  String edge=args[0],id=args[1],dir=args[2];
  String url="https://tars-mobile-qa.example.workers.dev/v1/mobile/"+id+"/client";
  String key=Files.readString(Path.of(dir,".setup-iphone-key"));
  String pin=ServerEndpoint.certificatePin(Files.readString(Path.of(dir,"mobile-tls/cert.pem")));
  if(ServerEndpoint.parse(url,pin)==null||ServerEndpoint.parse(url+"?leak",pin)!=null||ServerEndpoint.parse(url.replace("tars-mobile-qa","tarspos-android"),pin)!=null)throw new Error("routing");
  for(boolean bad:new boolean[]{true,false}){
   Request r=new Request.Builder().url(edge+"/v1/mobile/"+id+"/client").header("Authorization","Bearer "+MobileTunnel.proof(key,id)).build();
   int port=MobileTunnel.listen(r,new OkHttpClient.Builder().followRedirects(false).build());
   var ctor=ServerEndpoint.class.getDeclaredConstructor(String.class,String.class,String.class);ctor.setAccessible(true);
   ServerEndpoint ep=ctor.newInstance("https://127.0.0.1:"+port,"relay",bad?"0".repeat(64):pin);
   var con=ep.open("server-control",true,"");con.setReadTimeout(6000);con.setConnectTimeout(5000);
   con.setRequestProperty("Authorization","Bearer "+key);
   try{int code=con.getResponseCode();if(bad||code!=200)throw new Error("HTTP "+code);System.out.println("pinned API "+code);}
   catch(SSLHandshakeException e){if(!bad)throw e;System.out.println("wrong pin rejected");}
   finally{con.disconnect();}
   Thread.sleep(500);
  }
  System.exit(0);
 }
}
