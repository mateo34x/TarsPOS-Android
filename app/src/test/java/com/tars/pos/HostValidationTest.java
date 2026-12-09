package com.tars.pos;
import org.junit.Test;
import static org.junit.Assert.*;
public class HostValidationTest {
 @Test public void acceptsAllowedHosts() {
  for(String h:new String[]{"127.0.0.1","100.64.0.0","100.100.10.20","100.127.255.255"}) assertTrue(h,MainActivity.validHost(h));
 }
 @Test public void rejectsUnsafeOrMalformedHosts() {
  for(String h:new String[]{null,"","localhost","192.168.1.1","8.8.8.8","100.63.255.255","100.128.0.0","100.64.256.1","100.064.1.1","100.64.1.01","100.64.1.1:8766","100.64.1.1/path","100.64.1.1\n","http://100.64.1.1"}) assertFalse(String.valueOf(h),MainActivity.validHost(h));
 }
 @Test public void checksEntireSecondOctetRange() {
  for(int i=0;i<256;i++) assertEquals("octet "+i,i>=64&&i<=127,MainActivity.validHost("100."+i+".1.1"));
 }
}
