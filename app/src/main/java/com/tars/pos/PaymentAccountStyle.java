package com.tars.pos;

/** Pure presentation and amount rules; does not authorize or register payments. */
final class PaymentAccountStyle {
    static final String[] IDS={"nu","nequi","daviplata","bancolombia","other"};
    static final String[] NAMES={"Nu","Nequi","DaviPlata","Bancolombia","Otra entidad"};
    final int paper,ink,accent,keyBackground,keyInk,label,amountInk;
    final int[] gradient;
    private PaymentAccountStyle(int paper,int ink,int accent,int keyBackground,int keyInk,int label,int amountInk,int... gradient){
        this.paper=paper;this.ink=ink;this.accent=accent;this.keyBackground=keyBackground;this.keyInk=keyInk;
        this.label=label;this.amountInk=amountInk;this.gradient=gradient;
    }
    static int index(String id){for(int i=0;i<IDS.length;i++)if(IDS[i].equals(id))return i;throw new IllegalArgumentException("Entidad no válida");}
    static PaymentAccountStyle of(String id){
        switch(index(id)){
            case 0:return new PaymentAccountStyle(0xfff9f6fc,0xff291435,0xff741ab8,0xffe6d5f6,0xff4a1378,0xfff5eaff,0xffffffff,0xff5d0aa3,0xff7512b4,0xff8a20c4);
            case 1:return new PaymentAccountStyle(0xffffffff,0xff311031,0xffe92c91,0xfff6ddea,0xff481b47,0xffffe4f3,0xffffffff,0xff351034,0xff641747,0xff8e1f64);
            case 2:return new PaymentAccountStyle(0xfffafafb,0xff2e2528,0xffd31930,0xfffce0e1,0xff9a1b2b,0xfffff0f2,0xffffffff,0xffa90f29,0xffbf1231,0xffd01b3e);
            case 3:return new PaymentAccountStyle(0xff282724,0xffffffff,0xffffdf38,0xff3a3931,0xffffdf4d,0xff493c17,0xff282724,0xfffff0a0,0xffffe15f,0xffffd33d);
            default:return new PaymentAccountStyle(0xff262633,0xfff6f4fa,0xffd4c5f4,0xff39364d,0xffe6ddff,0xff3e295b,0xff24153e,0xffebe2ff,0xffd4c0fb,0xffbda1ec);
        }
    }
    static long amount(long total,boolean mixed,long partial){return total<=0||mixed&&(partial<=0||partial>=total)?-1:mixed?partial:total;}
}
