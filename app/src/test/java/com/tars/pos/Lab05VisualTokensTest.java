package com.tars.pos;
import org.junit.Test;
import static org.junit.Assert.*;

public class Lab05VisualTokensTest {
 @Test public void approvedSelectorSwatches(){
  int[] paper={0xfff8f1ff,0xfffff6fc,0xfffff5f4,0xff292824};
  int[] borders={0xffd1b4ed,0xffefbbd9,0xffefb9c0,0xff746b42};
  for(int i=0;i<4;i++){assertEquals(paper[i],PaymentAccountStyle.selectorPaper(i));assertEquals(borders[i],PaymentAccountStyle.selectorBorder(i));}
 }
 @Test public void independentAmountAndPosterBordersFollowV14(){
  int[] amount={0xffa750de,0xffbd4d91,0xfff17081,0xfffff4b7,0xffe7d8fc};
  int[] poster={0xffe1d4ed,0xffe9e0ea,0xffe1e2e9,0xff41403a,0xff4c465c};
  for(int i=0;i<5;i++){
   PaymentAccountStyle style=PaymentAccountStyle.of(PaymentAccountStyle.IDS[i]);
   assertEquals(amount[i],style.amountBorder);assertEquals(poster[i],style.posterBorder);
  }
 }
}
