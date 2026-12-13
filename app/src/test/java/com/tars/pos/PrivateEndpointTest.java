package com.tars.pos;

import org.junit.Test;
import static org.junit.Assert.*;

public class PrivateEndpointTest {
    private static final String PIN="aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899";

    @Test public void privateEndpointKeepsTlsForHttpAndWebSocket(){
        ServerEndpoint endpoint=ServerEndpoint.parse("https://192.168.1.25:8766/",PIN);
        assertNotNull(endpoint);
        assertEquals("https://192.168.1.25:8766/api/server-control?mode=test",endpoint.api("server-control",true));
        assertEquals("wss://192.168.1.25:8766/api/inbox/ws?mode=real",endpoint.inboxSocket(false));
        assertEquals("ws://127.0.0.1:8766/api/inbox/ws?mode=test",ServerEndpoint.parse("127.0.0.1","").inboxSocket(true));
    }

    @Test public void invalidDestinationsDoNotCreateTransport(){
        for(String address:new String[]{"http://192.168.1.2:8766","https://1.1.1.1:8766","https://192.168.001.2:8766",
                "https://192.168.1.2:443","https://192.168.1.2:8766/a","https://user@192.168.1.2:8766",
                "https://192.168.1.2:8766?redirect=elsewhere","https://172.32.0.1:8766"})
            assertNull(address,ServerEndpoint.parse(address,PIN));
        assertNull(ServerEndpoint.parse("https://10.0.0.1:8766",""));
        assertNull(ServerEndpoint.parse("https://10.0.0.1:8766","01"));
        assertTrue(ServerEndpoint.parse("https://172.17.0.1:8766",PIN.toUpperCase(java.util.Locale.ROOT)).encrypted());
    }
}
