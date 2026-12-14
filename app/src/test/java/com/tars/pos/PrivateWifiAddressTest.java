package com.tars.pos;
import org.junit.Test;
import static org.junit.Assert.*;
import java.util.Arrays;
import java.util.Collections;
public class PrivateWifiAddressTest {
 @Test public void onlyCanonicalPrivateHostAddresses(){
  for(String ip:new String[]{"192.168.1.2","10.0.0.42","172.16.2.3","172.31.2.3"})assertTrue(ip,PrivateWifiAddress.isPrivate(ip));
  for(String ip:new String[]{"127.0.0.1","100.64.1.2","8.8.8.8","169.254.1.2","172.32.1.2","192.168.1.0","192.168.1.255","192.168.01.2","192.168.1.256","::1","192.168.1.2/24"," 192.168.1.2"})assertFalse(ip,PrivateWifiAddress.isPrivate(ip));
 }
 @Test public void duplicateAddressIsOKButAmbiguityIsNot(){
  assertEquals("192.168.1.2",PrivateWifiAddress.single(Arrays.asList("192.168.1.2","192.168.1.2","127.0.0.1")));
  assertEquals("",PrivateWifiAddress.single(Arrays.asList("192.168.1.2","10.0.0.1")));
  assertEquals("",PrivateWifiAddress.single(Collections.emptyList()));
 }
 @Test public void urlIsOnlyConstructedFromPrivateHost(){
  assertEquals("https://192.168.1.2:8766",PrivateWifiAddress.httpsURL("192.168.1.2"));
  assertEquals("",PrivateWifiAddress.httpsURL("8.8.8.8"));
 }
}
