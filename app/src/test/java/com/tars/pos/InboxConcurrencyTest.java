package com.tars.pos;
import org.junit.Test;
import static org.junit.Assert.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
public class InboxConcurrencyTest {
 @Test public void concurrentReplayWithSerializedAcceptance() throws Exception {
  ExecutorService pool=Executors.newFixedThreadPool(20);
  AtomicLong last=new AtomicLong(-1);
  AtomicInteger accepted=new AtomicInteger();
  Object lock=new Object();
  try {
   for(long t=1;t<=50;t++){
    final long event=t;
    java.util.List<Future<?>> jobs=new java.util.ArrayList<>();
    for(int j=0;j<20;j++) jobs.add(pool.submit(()->{
     synchronized(lock){if(InboxPolicy.isNewer(event,last.get())){last.set(event);accepted.incrementAndGet();}}
    }));
    for(Future<?> job:jobs)job.get(10,TimeUnit.SECONDS);
   }
   assertEquals(50,accepted.get());
   assertEquals(50L,last.get());
  } finally {pool.shutdownNow();}
 }
}
