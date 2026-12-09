package com.tars.pos;
import org.junit.Test;
import static org.junit.Assert.*;
import okhttp3.*;
import okhttp3.mockwebserver.*;
import java.util.concurrent.*;
public class InboxWebSocketTest {
 @Test public void reconnectAfterServerClose() throws Exception {
  OkHttpClient client=new OkHttpClient.Builder().proxy(java.net.Proxy.NO_PROXY).followRedirects(false).build();
  try(MockWebServer server=new MockWebServer()){
   for(int i=0;i<2;i++) server.enqueue(new MockResponse().withWebSocketUpgrade(new WebSocketListener(){
    @Override public void onOpen(WebSocket w,Response r){w.send("event");w.close(1000,"restart");}
   }));
   for(int i=0;i<2;i++){
    CountDownLatch closed=new CountDownLatch(1);
    BlockingQueue<String> events=new LinkedBlockingQueue<>();
    WebSocket socket=client.newWebSocket(new Request.Builder().url(server.url("/api/inbox/ws?mode=test")).header("Authorization","Bearer test-token").build(),new WebSocketListener(){
     @Override public void onMessage(WebSocket w,String s){events.add(s);}
     @Override public void onClosing(WebSocket w,int code,String reason){w.close(code,null);}
     @Override public void onClosed(WebSocket w,int code,String reason){closed.countDown();}
    });
    try{assertEquals("event",events.poll(5,TimeUnit.SECONDS));assertTrue(closed.await(5,TimeUnit.SECONDS));RecordedRequest request=server.takeRequest(5,TimeUnit.SECONDS);assertNotNull(request);assertEquals("/api/inbox/ws?mode=test",request.getPath());assertEquals("Bearer test-token",request.getHeader("Authorization"));}finally{socket.cancel();}
   }
   assertEquals(2,server.getRequestCount());
  }finally{client.dispatcher().executorService().shutdownNow();client.connectionPool().evictAll();}
 }
}
