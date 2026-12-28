package com.tars.pos;

import org.junit.Test;
import static org.junit.Assert.*;

public class CatalogIdentityTest {
    @Test public void separatesBusinessesAndImmutableVersions() {
        String original=CatalogIdentity.photoKey("host","pin","key",0,"Arroz",18000);
        assertEquals(original,CatalogIdentity.photoKey("host","pin","key",0,"Arroz",18000));
        assertTrue(original.matches("[0-9a-f]{64}"));
        assertNotEquals(original,CatalogIdentity.photoKey("other","pin","key",0,"Arroz",18000));
        assertNotEquals(original,CatalogIdentity.photoKey("host","pin","other",0,"Arroz",18000));
        assertNotEquals(original,CatalogIdentity.photoKey("host","other","key",0,"Arroz",18000));
        assertNotEquals(original,CatalogIdentity.photoKey("host","pin","key",1,"Arroz",18000));
        assertNotEquals(original,CatalogIdentity.photoKey("host","pin","key",0,"Arroz",19000));
        assertNotEquals(original,CatalogIdentity.photoKey("host","pin","key",0,"Jugo",18000));
    }
    @Test public void preservesExactPesos() {
        assertEquals("999",ProductCatalogView.shortPrice(999));
        assertEquals("1K",ProductCatalogView.shortPrice(1000));
        assertEquals("18K",ProductCatalogView.shortPrice(18000));
        assertEquals("22.5K",ProductCatalogView.shortPrice(22500));
        assertEquals("22.501K",ProductCatalogView.shortPrice(22501));
        assertEquals("10000K",ProductCatalogView.shortPrice(10000000));
    }
}
