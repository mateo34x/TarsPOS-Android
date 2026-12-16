package com.tars.pos;

import android.content.res.ColorStateList;
import android.graphics.*;
import android.graphics.drawable.Drawable;
import android.view.Gravity;
import android.view.View;
import android.widget.*;
import com.google.android.material.card.MaterialCardView;
import com.google.android.material.button.MaterialButton;
import com.google.android.material.chip.Chip;

/** Shared PET design primitives, native Material Views + lightweight vector paths. */
final class PetUI {
    static String sexLabel(String code) {
        return "M".equals(code) ? "Macho" : "F".equals(code) ? "Hembra" : "Sin indicar";
    }
    private PetUI(){}
    static final int MINT=0xffb0ddc8, ACCENT=0xffc9baf5, SURFACE=0xff201e29, BG=0xff15141a, EDGE=0xff36333f, MUTED=0xffb5b2c0;
    static String cop(long n){return "$ "+String.format(java.util.Locale.US,"%,d",n).replace(',','.');}
    static String phone(String v){String p=v.replaceAll("[^0-9]","");return p.matches("573[0-9]{9}")?p.substring(2):v;}
    static LinearLayout card(MainActivity a,LinearLayout parent){
        MaterialCardView shell=new MaterialCardView(a);shell.setCardBackgroundColor(SURFACE);shell.setRadius(a.dp(20));shell.setCardElevation(0);shell.setStrokeColor(EDGE);shell.setStrokeWidth(a.dp(1));
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.bottomMargin=a.dp(12);parent.addView(shell,lp);
        LinearLayout inside=a.vertical();inside.setPadding(a.dp(15),a.dp(15),a.dp(15),a.dp(15));shell.addView(inside,new android.widget.FrameLayout.LayoutParams(-1,-2));return inside;
    }
    static Drawable icon(String type,int color){return new Glyph(type,color);}
    static ImageView image(MainActivity a,String type,int color){ImageView v=new ImageView(a);v.setImageDrawable(icon(type,color));v.setScaleType(ImageView.ScaleType.FIT_CENTER);return v;}
    static ImageButton iconButton(MainActivity a,String type,String description,Runnable action){
        ImageButton v=new ImageButton(a);v.setImageDrawable(icon(type,ACCENT));v.setBackground(a.bg(0xff302a43,22));v.setPadding(a.dp(10),a.dp(10),a.dp(10),a.dp(10));v.setContentDescription(description);v.setOnClickListener(w->action.run());return v;
    }
    static MaterialButton action(MainActivity a,String label,String type,boolean filled,Runnable onClick){
        MaterialButton b=new MaterialButton(a);b.setText(label);b.setAllCaps(false);b.setTextSize(14);b.setCornerRadius(a.dp(24));b.setMinHeight(a.dp(44));b.setInsetTop(0);b.setInsetBottom(0);
        b.setBackgroundTintList(ColorStateList.valueOf(filled?ACCENT:0xff302a43));b.setTextColor(filled?0xff191628:ACCENT);b.setIcon(icon(type,filled?0xff191628:ACCENT));b.setIconSize(a.dp(18));b.setIconTint(ColorStateList.valueOf(filled?0xff191628:ACCENT));b.setIconGravity(MaterialButton.ICON_GRAVITY_TEXT_START);b.setOnClickListener(v->onClick.run());return b;
    }
    static Chip chip(MainActivity a,String label,boolean selected,Runnable click){
        Chip b=new Chip(a);b.setText(label);b.setTextSize(12);b.setCheckable(false);b.setCheckedIconVisible(false);b.setChipBackgroundColor(ColorStateList.valueOf(selected?ACCENT:SURFACE));b.setTextColor(selected?0xff191628:MUTED);b.setChipStrokeWidth(a.dp(1));b.setChipStrokeColor(ColorStateList.valueOf(selected?ACCENT:EDGE));b.setEnsureMinTouchTargetSize(true);b.setOnClickListener(v->click.run());return b;
    }
    static LinearLayout search(MainActivity a,EditText field){
        LinearLayout row=new LinearLayout(a);row.setGravity(Gravity.CENTER_VERTICAL);row.setPadding(a.dp(12),0,a.dp(10),0);row.setBackground(a.bg(SURFACE,16));
        row.addView(image(a,"search",MUTED),new LinearLayout.LayoutParams(a.dp(22),a.dp(22)));field.setBackgroundColor(Color.TRANSPARENT);field.setTextColor(a.INK);field.setHintTextColor(MUTED);field.setTextSize(14);field.setPadding(a.dp(9),0,0,0);row.addView(field,new LinearLayout.LayoutParams(0,a.dp(50),1));return row;
    }
    static void fold(MainActivity a,LinearLayout parent,String title,String caption,boolean expanded,Runnable toggle){
        LinearLayout r=new LinearLayout(a);r.setGravity(Gravity.CENTER_VERTICAL);LinearLayout text=a.vertical();text.addView(a.text(title,16,a.INK,true));if(!caption.isEmpty())text.addView(a.text(caption,12,MUTED,false));r.addView(text,new LinearLayout.LayoutParams(0,-2,1));r.addView(image(a,expanded?"up":"down",MUTED),new LinearLayout.LayoutParams(a.dp(24),a.dp(24)));r.setMinimumHeight(a.dp(44));r.setContentDescription(title+(expanded?", colapsar":", expandir"));r.setOnClickListener(v->toggle.run());parent.addView(r);
    }
    private static final class Glyph extends Drawable{
        final String type;final Paint p=new Paint(3);Glyph(String t,int color){type=t;p.setColor(color);p.setStrokeWidth(1.75f);p.setStrokeCap(Paint.Cap.ROUND);p.setStrokeJoin(Paint.Join.ROUND);}
        void line(Canvas c,float... xy){Path path=new Path();path.moveTo(xy[0],xy[1]);for(int i=2;i<xy.length;i+=2)path.lineTo(xy[i],xy[i+1]);c.drawPath(path,p);}
        void round(Canvas c,float l,float t,float r,float b,float rad){c.drawRoundRect(l,t,r,b,rad,rad,p);}
        @Override public void draw(Canvas c){c.save();c.translate(getBounds().left,getBounds().top);c.scale(getBounds().width()/24f,getBounds().height()/24f);p.setStyle(Paint.Style.STROKE);
            switch(type){
                case "search":c.drawCircle(10,10,5.8f,p);line(c,14.4f,14.4f,20,20);break;
                case "up":line(c,6,15,12,9,18,15);break;
                case "down":line(c,6,9,12,15,18,9);break;
                case "left":line(c,15,5,8,12,15,19);break;
                case "right":line(c,9,5,16,12,9,19);break;
                case "more":p.setStyle(Paint.Style.FILL);for(int x=5;x<=19;x+=7)c.drawCircle(x,12,1.65f,p);break;
                case "cash":round(c,2.5f,5.5f,21.5f,18.5f,2);c.drawOval(9,8,15,16,p);line(c,5,9,6,9);line(c,18,15,19,15);break;
                case "transfer":line(c,3,7,20,7,16,3);line(c,21,17,4,17,8,21);break;
                case "mixed":round(c,3,6,19,19,2);line(c,6,3,21,3,21,14);line(c,7,12,15,12);line(c,11,9,11,15);break;
                case "calendar":round(c,4,5,20,21,2);line(c,4,10,20,10);line(c,8,3,8,7);line(c,16,3,16,7);line(c,9,15,15,15);line(c,12,12,12,18);break;
                case "person":c.drawCircle(9,7,3,p);c.drawArc(2,12,16,23,180,180,false,p);line(c,19,8,19,16);line(c,15,12,23,12);break;
                case "check":c.drawCircle(12,12,9,p);line(c,7.5f,12,10.5f,15,16.5f,9);break;
                case "delivered":round(c,4,7,20,20,2);line(c,8,7,8,4,16,4,16,7);line(c,8,13,11,16,16,11);break;
                case "cancel":c.drawCircle(12,12,9,p);line(c,9,9,15,15);line(c,15,9,9,15);break;
                case "send":line(c,3,11,21,3,15,21,11,13,3,11);line(c,11,13,21,3);break;
                case "clock":c.drawCircle(12,12,9,p);line(c,12,6,12,12,16,14);break;
                case "dog":line(c,5,10,3,5,8,4,10,8,14,8,17,4,21,5,19,10,19,16,16,20,8,20,5,16,5,10);p.setStyle(Paint.Style.FILL);c.drawCircle(9,12,1,p);c.drawCircle(15,12,1,p);c.drawOval(10,15,14,17,p);break;
                case "cat":line(c,4,10,4,3,10,8,14,8,20,3,20,10,21,14,18,19,12,21,6,19,3,14,4,10);line(c,2,13,7,14);line(c,17,14,22,13);p.setStyle(Paint.Style.FILL);c.drawCircle(9,12,1,p);c.drawCircle(15,12,1,p);c.drawCircle(12,15,1,p);break;
                default:p.setStyle(Paint.Style.FILL);c.drawOval(4,6,8,12,p);c.drawOval(9,3,13,10,p);c.drawOval(14,5,18,12,p);c.drawOval(19,9,22,14,p);c.drawOval(6,13,18,21,p);break;
            }c.restore();
        }
        @Override public int getIntrinsicWidth(){return 24;}
        @Override public int getIntrinsicHeight(){return 24;}
        @Override public void setAlpha(int alpha){p.setAlpha(alpha);invalidateSelf();}
        @Override public void setColorFilter(ColorFilter filter){p.setColorFilter(filter);invalidateSelf();}
        @Override public int getOpacity(){return PixelFormat.TRANSLUCENT;}
    }
}
