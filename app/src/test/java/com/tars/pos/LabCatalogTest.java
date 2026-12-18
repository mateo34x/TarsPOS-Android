package com.tars.pos;

import org.junit.Test;
import static org.junit.Assert.assertEquals;

public class LabCatalogTest {
    @Test public void preservesExactPesos(){
        assertEquals("999",LabCatalog.shortPrice(999));
        assertEquals("1K",LabCatalog.shortPrice(1000));
        assertEquals("18K",LabCatalog.shortPrice(18000));
        assertEquals("22.5K",LabCatalog.shortPrice(22500));
        assertEquals("22.501K",LabCatalog.shortPrice(22501));
        assertEquals("10000K",LabCatalog.shortPrice(10000000));
    }
}
