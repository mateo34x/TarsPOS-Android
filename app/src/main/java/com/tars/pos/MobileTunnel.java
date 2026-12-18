package com.tars.pos;

import java.io.*;
import java.net.*;
import java.util.*;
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
        .readTimeout(0,TimeUnit.MILLISECONDS).build();
    private static final Semaphore SLOTS=new Semaphore(8);
    private static final int MAX_HUBS=2;
    private static final LinkedHashMap<String,Hub> HUBS=new LinkedHashMap<>(8,0.75f,true);

    static boolean matches(String url){return url!=null && URL_PATTERN.matcher(url).matches();}
    static String proof(String key,String id)throws GeneralSecurityException{
        if(!key.matches("[a-f0-9]{64}"))throw new GeneralSecurityException("Clave inválida");
        Mac mac=Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(ByteString.decodeHex(key).toByteArray(),"HmacSHA256"));
        return ByteString.of(mac.doFinal(("TARS/mobile/v1/"+id).getBytes(StandardCharsets.UTF_8))).hex();
    }
    static synchronized int open(String url,String key)throws IOException,GeneralSecurityException{
        Matcher matcher=URL_PATTERN.matcher(url);
        if(!matcher.matches())throw new IOException("URL móvil no autorizada");
        String scoped=proof(key,matcher.group(1));
        String identity=url+":"+scoped;
        Hub hub=HUBS.get(identity);
        if(hub==null||hub.closed()){
            Request request=new Request.Builder().url("wss"+url.substring(5))
                .header("Authorization","Bearer "+scoped).build();
            hub=new Hub(request,EDGE);
            HUBS.put(identity,hub);
        }
        while(HUBS.size()>MAX_HUBS){
            Iterator<Map.Entry<String,Hub>> iterator=HUBS.entrySet().iterator();
            Map.Entry<String,Hub> old=iterator.next();iterator.remove();
            if(old.getValue()!=hub)old.getValue().close();
        }
        return hub.port();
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

    private static final class Hub implements Closeable {
        private final ServerSocket listener;
        private final Request request;
        private final OkHttpClient client;
        private final Semaphore channels=new Semaphore(2,true);
        private final Set<Socket> locals=Collections.newSetFromMap(new ConcurrentHashMap<Socket,Boolean>());
        private volatile boolean closed;

        Hub(Request request,OkHttpClient client)throws IOException{
            this.request=request;this.client=client;
            listener=new ServerSocket(0,16,InetAddress.getByName("127.0.0.1"));
            Thread acceptor=new Thread(this::accept,"tars-mobile-loopback");
            acceptor.setDaemon(true);acceptor.start();
        }
        int port(){return listener.getLocalPort();}
        boolean closed(){return closed||listener.isClosed();}
        private void accept(){
            while(!closed){
                try{
                    Socket local=listener.accept();
                    local.setTcpNoDelay(true);
                    if(locals.size()>=8){local.close();continue;}
                    locals.add(local);
                    Thread bridge=new Thread(()->run(local),"tars-mobile-tls");
                    bridge.setDaemon(true);bridge.start();
                }catch(IOException error){
                    if(!closed)TarsDiagnostics.record(TarsDiagnostics.Event.WS_ERROR,0,0);
                    close();break;
                }
            }
        }
        private void run(Socket local){
            boolean acquired=false;
            try{
                acquired=channels.tryAcquire(5,TimeUnit.SECONDS);
                if(!acquired){TarsDiagnostics.record(TarsDiagnostics.Event.WS_TIMEOUT,0,5000);return;}
                connect(local,request,client);
            }catch(InterruptedException error){Thread.currentThread().interrupt();}
            catch(IOException ignored){}
            finally{
                locals.remove(local);
                try{local.close();}catch(IOException ignored){}
                if(acquired)channels.release();
            }
        }
        @Override public void close(){
            closed=true;
            try{listener.close();}catch(IOException ignored){}
            for(Socket local:locals)try{local.close();}catch(IOException ignored){}
            locals.clear();
        }
    }

    private static void connect(Socket local,Request request,OkHttpClient client)throws IOException{
        final OutputStream output=local.getOutputStream();
        final CountDownLatch ready=new CountDownLatch(1);
        WebSocket socket=client.newWebSocket(request,new WebSocketListener(){
            void end(){try{local.close();}catch(IOException ignored){}ready.countDown();}
            @Override public void onOpen(WebSocket webSocket,Response response){
                TarsDiagnostics.record(TarsDiagnostics.Event.WS_OPEN,response.code(),0);ready.countDown();
            }
            @Override public void onMessage(WebSocket webSocket,ByteString bytes){
                try{
                    if(bytes.size()>131072)throw new IOException();
                    synchronized(output){output.write(bytes.toByteArray());output.flush();}
                }catch(IOException error){end();}
            }
            @Override public void onMessage(WebSocket webSocket,String unexpected){end();}
            @Override public void onClosing(WebSocket webSocket,int code,String reason){
                TarsDiagnostics.record(TarsDiagnostics.Event.WS_CLOSE,code,0);end();
            }
            @Override public void onFailure(WebSocket webSocket,Throwable error,Response response){
                TarsDiagnostics.record(TarsDiagnostics.Event.WS_ERROR,response==null?0:response.code(),0);end();
            }
            @Override public void onClosed(WebSocket webSocket,int code,String reason){end();}
        });
        try{
            if(!ready.await(8,TimeUnit.SECONDS)){
                TarsDiagnostics.record(TarsDiagnostics.Event.WS_TIMEOUT,0,8000);return;
            }
            if(local.isClosed())return;
            InputStream input=local.getInputStream();
            byte[] buffer=new byte[16384];
            for(int count;(count=input.read(buffer))!=-1;){
                if(socket.queueSize()>4194304||!socket.send(ByteString.of(buffer,0,count)))return;
            }
        }catch(InterruptedException error){Thread.currentThread().interrupt();}
        finally{socket.cancel();}
    }
}
