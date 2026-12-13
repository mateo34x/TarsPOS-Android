package com.tars.pos;

import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class ConnectionSecrets {
    private static final String ALIAS="tars-installer-api-v1";

    static synchronized String read(SharedPreferences prefs) {
        String host=prefs.getString("pilotHost","127.0.0.1"),pin=prefs.getString("privatePin","");
        if(!prefs.contains("accessCipher")){
            String previous=prefs.getString("key","");
            if(!previous.isEmpty())try{write(prefs,host,pin,previous);}catch(Exception ignored){}
            return previous;
        }
        try {
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            byte[] iv=Base64.decode(prefs.getString("accessIv",""),Base64.NO_WRAP);
            cipher.init(Cipher.DECRYPT_MODE,keystoreKey(false),new GCMParameterSpec(128,iv));
            cipher.updateAAD(aad(host,pin));
            byte[] ciphertext=Base64.decode(prefs.getString("accessCipher",""),Base64.NO_WRAP);
            return new String(cipher.doFinal(ciphertext),StandardCharsets.UTF_8);
        }catch(Exception unavailable){return "";}
    }

    static synchronized void write(SharedPreferences prefs,String host,String pin,String key)throws Exception {
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE,keystoreKey(true));
        cipher.updateAAD(aad(host,pin));
        byte[] bytes=cipher.doFinal(key.getBytes(StandardCharsets.UTF_8));
        boolean stored=prefs.edit().putString("pilotHost",host).putString("privatePin",pin)
            .putString("accessCipher",Base64.encodeToString(bytes,Base64.NO_WRAP))
            .putString("accessIv",Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP))
            .remove("key").commit();
        if(!stored)throw new GeneralSecurityException("No se pudo guardar la conexión de forma segura");
    }

    private static byte[] aad(String host,String pin){return (host+"\n"+pin).getBytes(StandardCharsets.UTF_8);}

    private static SecretKey keystoreKey(boolean create)throws Exception{
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if(store.containsAlias(ALIAS))return (SecretKey)store.getKey(ALIAS,null);
        if(!create)throw new GeneralSecurityException("Llave local no disponible");
        KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }
}
