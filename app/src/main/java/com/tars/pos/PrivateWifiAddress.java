package com.tars.pos;

import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.Set;

/** Only canonical RFC1918 IPv4 addresses, with no guessing when multiple exist. */
final class PrivateWifiAddress {
    private PrivateWifiAddress(){}
    static boolean isPrivate(String value){
        if(value==null)return false;
        String[] parts=value.split("\\.",-1);
        if(parts.length!=4)return false;
        int[] a=new int[4];
        for(int i=0;i<4;i++){
            if(!parts[i].matches("[0-9]{1,3}"))return false;
            a[i]=Integer.parseInt(parts[i]);
            if(a[i]>255||!parts[i].equals(Integer.toString(a[i])))return false;
        }
        if(a[3]==0||a[3]==255)return false;
        return a[0]==10||(a[0]==172&&a[1]>=16&&a[1]<=31)||(a[0]==192&&a[1]==168);
    }
    static String single(Collection<String> candidates){
        Set<String> valid=new LinkedHashSet<>();
        for(String v:candidates)if(isPrivate(v))valid.add(v);
        return valid.size()==1?valid.iterator().next():"";
    }
    static String httpsURL(String ip){return isPrivate(ip)?"https://"+ip+":8766":"";}
}
