package com.tars.pos;
import org.junit.Test;
import static org.junit.Assert.*;
import okhttp3.*;
import okhttp3.mockwebserver.*;
import java.util.concurrent.*;
import java.util.*;
public class InboxLoadTest {
 @Test public void parallelHttpRequests() throws Exception {
  ExecutorService pool=Executors.newFixedThreadPool(16);
  OkHttpClient client=new OkHttpClient.Builder().proxy(java.net.Proxy.NO_PROXY).callTimeout(10,TimeUnit.SECONDS).build();
  try(MockWebServer server=new MockWebServer()){
   for(int i=0;i<160;i++)server.enqueue(new MockResponse().setBody("{}"));
   List<Future<Integer>> jobs=new ArrayList<>();
   for(int i=0;i<160;i++)jobs.add(pool.submit(()->{try(Response r=client.newCall(new Request.Builder().url(server.url("/api/inbox?mode=test")).build()).execute()){return r.code();}}));
   for(Future<Integer> job:jobs)assertEquals(200,job.get(15,TimeUnit.SECONDS).intValue());
   assertEquals(160,server.getRequestCount());
  }finally{pool.shutdownNow();client.dispatcher().executorService().shutdownNow();client.connectionPool().evictAll();}
 }
}
