package com.tars.pos;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.Proxy;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.Collection;
import java.util.List;
import java.util.Locale;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;
import okhttp3.OkHttpClient;

final class ServerEndpoint {
    final String origin, address, pin;
    private static ServerEndpoint lastPrivate, lastMobile;
    private ServerEndpoint relay;
    private javax.net.ssl.SSLSocketFactory sockets;
    private SSLContext context;
    private X509TrustManager trust;

    private ServerEndpoint(String origin,String address,String pin) {
        this.origin=origin;this.address=address;this.pin=pin;
    }

    static ServerEndpoint parse(String input,String fingerprint) {
        if(input==null)return null;
        String origin=input.trim(), pin=normalizePin(fingerprint);
        if(MobileTunnel.matches(origin)&&pin.matches("[a-f0-9]{64}")){
            synchronized(ServerEndpoint.class){
                if(lastMobile==null||!lastMobile.origin.equals(origin)||!lastMobile.pin.equals(pin))
                    lastMobile=new ServerEndpoint(origin,"mobile",pin);
                return lastMobile;
            }
        }
        if(MainActivity.validHost(origin))return new ServerEndpoint("http://"+origin+":8866",origin,"");
        if(origin.endsWith("/"))origin=origin.substring(0,origin.length()-1);
        if(!origin.matches("https://[0-9.]{7,15}:8866")||!pin.matches("[a-f0-9]{64}"))return null;
        String host=origin.substring(8,origin.length()-5);
        String[] octets=host.split("\\.",-1);
        if(octets.length!=4)return null;
        int[] numbers=new int[4];
        for(int i=0;i<4;i++){
            if(!octets[i].matches("0|[1-9][0-9]{0,2}"))return null;
            numbers[i]=Integer.parseInt(octets[i]);
            if(numbers[i]>255)return null;
        }
        boolean privateIp=numbers[0]==10||(numbers[0]==172&&numbers[1]>=16&&numbers[1]<=31)||(numbers[0]==192&&numbers[1]==168);
        if(!privateIp)return null;
        synchronized(ServerEndpoint.class){
            if(lastPrivate==null||!lastPrivate.origin.equals(origin)||!lastPrivate.pin.equals(pin))
                lastPrivate=new ServerEndpoint(origin,host,pin);
            return lastPrivate;
        }
    }

    static String normalizePin(String value) {
        return value==null?"":value.trim().toLowerCase(Locale.ROOT).replace(":","");
    }

    static String certificatePin(String pem)throws GeneralSecurityException {
        if(pem.length()>16384||!pem.trim().matches("(?s)-----BEGIN CERTIFICATE-----[\\r\\nA-Za-z0-9+/= ]+-----END CERTIFICATE-----"))
            throw new CertificateException("Certificado PEM inválido");
        X509Certificate cert=(X509Certificate)CertificateFactory.getInstance("X.509")
            .generateCertificate(new ByteArrayInputStream(pem.getBytes(StandardCharsets.US_ASCII)));
        return fingerprint(cert.getEncoded());
    }

    private static String fingerprint(byte[] bytes)throws GeneralSecurityException {
        byte[] digest=MessageDigest.getInstance("SHA-256").digest(bytes);
        StringBuilder result=new StringBuilder(64);
        for(byte value:digest) result.append(String.format(Locale.ROOT,"%02x",value & 0xff));
        return result.toString();
    }

    synchronized ServerEndpoint transport(String key)throws IOException,GeneralSecurityException{
        if(!"mobile".equals(address))return this;
        String local="https://127.0.0.1:"+MobileTunnel.open(origin,key);
        if(relay==null||!relay.origin.equals(local))relay=new ServerEndpoint(local,"relay",pin);
        return relay;
    }
    private boolean relayPeer(String host,javax.net.ssl.SSLSession session){
        try{
            if(!"127.0.0.1".equals(host))return false;
            X509Certificate leaf=(X509Certificate)session.getPeerCertificates()[0];
            leaf.checkValidity();
            return pin.equals(fingerprint(leaf.getEncoded()));
        }catch(Exception e){return false;}
    }
    boolean encrypted() {return !pin.isEmpty();}
    String api(String path,boolean test){if("mobile".equals(address))throw new IllegalStateException("Falta canal TLS");return origin+"/api/"+path+"?mode="+(test?"test":"real");}
    String inboxSocket(boolean test){return (encrypted()?"wss":"ws")+api("inbox/ws",test).substring(encrypted()?5:4);}

    HttpURLConnection open(String path,boolean test,String query)throws IOException,GeneralSecurityException{
        HttpURLConnection connection=(HttpURLConnection)new URL(api(path,test)+query).openConnection(Proxy.NO_PROXY);
        connection.setInstanceFollowRedirects(false);
        if(encrypted()){
            HttpsURLConnection tls=(HttpsURLConnection)connection;
            tls.setSSLSocketFactory(socketFactory());
            if("relay".equals(address))tls.setHostnameVerifier(this::relayPeer);
        }
        return connection;
    }

    OkHttpClient client(OkHttpClient base)throws GeneralSecurityException {
        if(!encrypted())return base;
        SSLContext pinned=ssl();
        OkHttpClient.Builder builder=base.newBuilder().sslSocketFactory(pinned.getSocketFactory(),trust);
        if("relay".equals(address))builder.hostnameVerifier(this::relayPeer).retryOnConnectionFailure(false);
        return builder.build();
    }

    private synchronized javax.net.ssl.SSLSocketFactory socketFactory()throws GeneralSecurityException {
        if(sockets==null)sockets=ssl().getSocketFactory();
        return sockets;
    }
    private synchronized SSLContext ssl()throws GeneralSecurityException {
        if(context!=null)return context;
        SSLContext result=SSLContext.getInstance("TLS");
        X509TrustManager manager=manager();
        result.init(null,new TrustManager[]{manager},null);
        trust=manager;context=result;
        return result;
    }

    private X509TrustManager manager(){
        return new X509TrustManager(){
            @Override public void checkClientTrusted(X509Certificate[] certificates,String authType)throws CertificateException{
                throw new CertificateException("Autenticación de cliente no configurada");
            }
            @Override public void checkServerTrusted(X509Certificate[] certificates,String authType)throws CertificateException{
                if(certificates==null||certificates.length==0)throw new CertificateException("Certificado ausente");
                X509Certificate leaf=certificates[0];
                try{
                    if(!pin.equals(fingerprint(leaf.getEncoded())))throw new CertificateException("La huella SHA-256 no coincide");
                    leaf.checkValidity();
                    leaf.verify(leaf.getPublicKey());
                    if("relay".equals(address))return;
                    Collection<List<?>> names=leaf.getSubjectAlternativeNames();
                    if(names!=null)for(List<?> san:names){
                        if(san.size()>1&&Integer.valueOf(7).equals(san.get(0))&&address.equals(san.get(1)))return;
                    }
                    throw new CertificateException("La IP no coincide con el certificado");
                }catch(GeneralSecurityException error){throw new CertificateException("Certificado privado no válido",error);}
            }
            @Override public X509Certificate[] getAcceptedIssuers(){return new X509Certificate[0];}
        };
    }
}
