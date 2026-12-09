package com.tars.pos;
import org.junit.Test;
import static org.junit.Assert.*;
import okhttp3.*;
import okhttp3.mockwebserver.*;
import java.util.concurrent.TimeUnit;
public class InboxTransportTest {
 private OkHttpClient client(){return new OkHttpClient.Builder().proxy(java.net.Proxy.NO_PROXY).followRedirects(false).followSslRedirects(false).callTimeout(2,TimeUnit.SECONDS).build();}
 @Test public void bearerAndMode() throws Exception {
  try(MockWebServer server=new MockWebServer()){
   server.enqueue(new MockResponse().setBody("{\"conversations\":[]}"));
   try(Response r=client().newCall(new Request.Builder().url(server.url("/api/inbox?mode=test")).header("Authorization","Bearer test-token").build()).execute()){assertEquals(200,r.code());}
   RecordedRequest q=server.takeRequest(2,TimeUnit.SECONDS);assertNotNull(q);assertEquals("/api/inbox?mode=test",q.getPath());assertEquals("Bearer test-token",q.getHeader("Authorization"));
  }
 }
 @Test public void redirectsNotFollowed() throws Exception {
  try(MockWebServer server=new MockWebServer()){
   server.enqueue(new MockResponse().setResponseCode(302).addHeader("Location",server.url("/unexpected")));
   try(Response r=client().newCall(new Request.Builder().url(server.url("/api/inbox")).build()).execute()){assertEquals(302,r.code());}
   assertEquals(1,server.getRequestCount());
  }
 }
 @Test public void serverFailureAndRecovery() throws Exception {
  try(MockWebServer server=new MockWebServer()){
   server.enqueue(new MockResponse().setResponseCode(503));server.enqueue(new MockResponse().setBody("{}"));
   OkHttpClient c=client();Request q=new Request.Builder().url(server.url("/api/inbox")).build();
   try(Response r=c.newCall(q).execute()){assertFalse(r.isSuccessful());}
   try(Response r=c.newCall(q).execute()){assertTrue(r.isSuccessful());}
  }
 }
}
