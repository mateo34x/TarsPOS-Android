package com.tars.pos;

import java.io.*;
import java.net.*;
import java.util.concurrent.*;
import java.util.regex.*;
import java.nio.charset.StandardCharsets;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.security.GeneralSecurityException;
import okhttp3.*;
import okio.ByteString;

/** The relay sees a scoped token and opaque TLS records, never the local API key. */
final class MobileTunnel {
    private static final Pattern URL_PATTERN=Pattern.compile(
        "https://tars-mobile-qa[.][a-z0-9][a-z0-9-]{0,62}[.]workers[.]dev/v1/mobile/"+
        "([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})/client");
    private static final OkHttpClient EDGE=new OkHttpClient.Builder()
        .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
        .proxy(Proxy.NO_PROXY).pingInterval(15,TimeUnit.SECONDS).connectTimeout(6,TimeUnit.SECONDS)
        .readTimeout(8,TimeUnit.SECONDS).build();
    private static final Semaphore SLOTS=new Semaphore(8);

    static boolean matches(String url){return url!=null && URL_PATTERN.matcher(url).matches();}
    static String proof(String key,String id)throws GeneralSecurityException{
        if(!key.matches("[a-f0-9]{64}"))throw new GeneralSecurityException("Clave inválida");
        Mac mac=Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(ByteString.decodeHex(key).toByteArray(),"HmacSHA256"));
        return ByteString.of(mac.doFinal(("TARS/mobile/v1/"+id).getBytes(StandardCharsets.UTF_8))).hex();
    }
    static int open(String url,String key)throws IOException,GeneralSecurityException{
        Matcher m=URL_PATTERN.matcher(url);
        if(!m.matches())throw new IOException("URL móvil no autorizada");
        Request req=new Request.Builder().url("wss"+url.substring(5))
            .header("Authorization","Bearer "+proof(key,m.group(1))).build();
        return listen(req,EDGE);
    }
    static int listen(Request req,OkHttpClient client)throws IOException{
        if(!SLOTS.tryAcquire()){TarsDiagnostics.record(TarsDiagnostics.Event.WS_ERROR,0,0);throw new IOException("Canal móvil ocupado");}
        final ServerSocket listener;
        try{listener=new ServerSocket(0,1,InetAddress.getByName("127.0.0.1"));}
        catch(IOException e){SLOTS.release();throw e;}
        int port=listener.getLocalPort();
        Thread worker=new Thread(()->{
            try(ServerSocket once=listener){
                once.setSoTimeout(10000);
                try(Socket local=once.accept()){
                    once.close();
                    local.setTcpNoDelay(true);
                    connect(local,req,client);
                }
            }catch(IOException ignored){}finally{SLOTS.release();}
        },"tars-mobile-tls");
        worker.setDaemon(true);worker.start();
        return port;
    }
    private static void connect(Socket local,Request req,OkHttpClient client)throws IOException{
        final OutputStream output=local.getOutputStream();
        final CountDownLatch ready=new CountDownLatch(1);
        WebSocket ws=client.newWebSocket(req,new WebSocketListener(){
            void end(){try{local.close();}catch(IOException ignored){}ready.countDown();}
            @Override public void onOpen(WebSocket socket,Response response){TarsDiagnostics.record(TarsDiagnostics.Event.WS_OPEN,response.code(),0);ready.countDown();}
            @Override public void onMessage(WebSocket socket,ByteString b){
                try{if(b.size()>131072)throw new IOException();output.write(b.toByteArray());}
                catch(IOException e){end();}
            }
            @Override public void onMessage(WebSocket socket,String unexpected){end();}
            @Override public void onClosing(WebSocket socket,int code,String reason){TarsDiagnostics.record(TarsDiagnostics.Event.WS_CLOSE,code,0);end();}
            @Override public void onFailure(WebSocket socket,Throwable t,Response r){TarsDiagnostics.record(TarsDiagnostics.Event.WS_ERROR,r==null?0:r.code(),0);end();}
            @Override public void onClosed(WebSocket socket,int code,String reason){end();}
        });
        try{
            if(!ready.await(8,TimeUnit.SECONDS)){TarsDiagnostics.record(TarsDiagnostics.Event.WS_TIMEOUT,0,8000);return;}if(local.isClosed())return;
            InputStream in=local.getInputStream();
            byte[] buf=new byte[16384];
            for(int n;(n=in.read(buf))!=-1;){
                if(ws.queueSize()>4194304||!ws.send(ByteString.of(buf,0,n)))return;
            }
        }catch(InterruptedException e){Thread.currentThread().interrupt();}
        finally{ws.cancel();}
    }
}
