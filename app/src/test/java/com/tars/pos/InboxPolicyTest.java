package com.tars.pos;
import org.junit.Test;
import static org.junit.Assert.*;
public class InboxPolicyTest {
 @Test public void rejectsDuplicatesAndOldEvents(){assertFalse(InboxPolicy.isNewer(10,10));assertFalse(InboxPolicy.isNewer(9,10));assertTrue(InboxPolicy.isNewer(11,10));}
 @Test public void rejectsInvalidTimestamps(){assertFalse(InboxPolicy.isNewer(0,-1));assertFalse(InboxPolicy.isNewer(-1,-2));assertTrue(InboxPolicy.isNewer(1,-1));}
 @Test public void replaySequence(){long last=-1;int accepted=0;for(long t=1;t<=1000;t++){for(long event:new long[]{t,t,t-1}){if(InboxPolicy.isNewer(event,last)){last=event;accepted++;}}}assertEquals(1000,accepted);assertEquals(1000L,last);}
}
