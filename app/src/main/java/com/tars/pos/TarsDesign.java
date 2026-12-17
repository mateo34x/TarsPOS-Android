package com.tars.pos;

import android.graphics.drawable.GradientDrawable;

/** Native UI tokens aligned with the existing iOS TarsTheme. No runtime dependencies. */
final class TarsDesign {
    static final int BG=0xff0c0c11, SURFACE=0xff1d1d25, INK=0xfffafafa,
        MUTED=0xffb5b5c2, ACCENT=0xffc7b8f7, ON_ACCENT=0xff1a142b,
        MINT=0xff94e0ba, OUTLINE=0xff303039, ACCENT_SURFACE=0xff302b40,
        ACCENT_SHADE=0xffb9abdF, ACCENT_DIVIDER=0xffa99fc7, RIPPLE=0x22c7b8f7;
    static final int CARD_RADIUS=22, BUTTON_RADIUS=16;
    private TarsDesign() {}
    static GradientDrawable salesGradient(int radiusPx) {
        GradientDrawable d=new GradientDrawable(GradientDrawable.Orientation.TL_BR,
            new int[]{0xffdbd1fa, ACCENT});
        d.setCornerRadius(radiusPx);
        return d;
    }
}
