package com.tars.pos;
final class InboxPolicy {
 private InboxPolicy() {}
 static boolean isNewer(long incoming,long previous){return incoming>0 && incoming>previous;}
}
