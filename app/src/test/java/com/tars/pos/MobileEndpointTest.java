package com.tars.pos;

import org.junit.Test;
import static org.junit.Assert.*;

public class MobileEndpointTest {
    static final String ID="12345678-1234-1234-1234-123456789abc";
    static final String DEST="https://tars-mobile-qa.example.workers.dev/v1/mobile/"+ID+"/client";
    static final String PIN="0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    @Test public void onlyDedicatedTestWorkerAndValidPin(){
        assertNotNull(ServerEndpoint.parse(DEST,PIN));
        assertNull(ServerEndpoint.parse(DEST,""));
        for(String bad:new String[]{DEST+"?redirect=1",DEST+"#x",DEST.replace("https:","http:"),
              DEST.replace("tars-mobile-qa","tarspos-android"),DEST.replace("/client","/agent")})
            assertNull(ServerEndpoint.parse(bad,PIN));
    }
    @Test(expected=IllegalStateException.class)
    public void neverSendAnApiRequestDirectlyToWorker(){
        ServerEndpoint.parse(DEST,PIN).api("dashboard",true);
    }
    @Test public void credentialMatchesTermux()throws Exception{
        assertEquals("cf931607a7212cb0279415735a74b03d89e4ae8e702e8223563a4e50ea0f84f6",MobileTunnel.proof(PIN,ID));
    }
}
