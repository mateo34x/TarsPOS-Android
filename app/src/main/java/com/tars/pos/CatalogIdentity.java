package com.tars.pos;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/** Private photo namespace for an immutable, server-assigned product slot. */
final class CatalogIdentity {
    private CatalogIdentity() {}
    static String photoKey(String host,String pin,String key,int slot,String name,long price) {
        try {
            MessageDigest sha=MessageDigest.getInstance("SHA-256");
            for (String part:new String[]{host,pin,key,Integer.toString(slot),name,Long.toString(price)}) {
                byte[] value=part.getBytes(StandardCharsets.UTF_8);
                sha.update(Integer.toString(value.length).getBytes(StandardCharsets.US_ASCII));
                sha.update((byte)':');
                sha.update(value);
            }
            StringBuilder hex=new StringBuilder(64);
            for(byte value:sha.digest())hex.append(String.format(java.util.Locale.ROOT,"%02x",value&255));
            return hex.toString();
        } catch(java.security.NoSuchAlgorithmException e) { throw new AssertionError(e); }
    }
}
