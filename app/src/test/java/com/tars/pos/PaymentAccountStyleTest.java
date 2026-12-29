package com.tars.pos;
import org.junit.Test;
import static org.junit.Assert.*;
public class PaymentAccountStyleTest {
 @Test public void fullAndMixedAmounts(){
  assertEquals(24000,PaymentAccountStyle.amount(24000,false,10000));
  assertEquals(10000,PaymentAccountStyle.amount(24000,true,10000));
  assertEquals(-1,PaymentAccountStyle.amount(24000,true,0));
  assertEquals(-1,PaymentAccountStyle.amount(24000,true,24000));
  assertEquals(-1,PaymentAccountStyle.amount(0,false,0));
 }
 @Test public void allFiveHaveOwnGradient(){
  java.util.Set<Integer> starts=new java.util.HashSet<>();
  for(String id:PaymentAccountStyle.IDS){PaymentAccountStyle style=PaymentAccountStyle.of(id);assertEquals(3,style.gradient.length);assertTrue(starts.add(style.gradient[0]));}
  assertEquals(0xff282724,PaymentAccountStyle.of("bancolombia").amountInk);
 }
 @Test(expected=IllegalArgumentException.class) public void unknownBankRejected(){PaymentAccountStyle.of("../x");}
}
