package com.tars.pos;

import android.view.View;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import org.json.JSONObject;

abstract class InstallerPage {
    interface Result { void accept(JSONObject value); }
    final MainActivity activity;
    final MainActivity.ApiSession session;
    final LinearLayout screen, body;
    final TextView status;
    final Runnable back;
    private boolean pending;
    boolean embedded;
    final boolean requestInFlight(){return pending;}

    InstallerPage(MainActivity activity, String title, Runnable back) {
        this.activity = activity;
        this.session = activity.apiSession();
        this.back = back;
        screen = activity.vertical();
        screen.setBackgroundColor(activity.BG);
        androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(screen,(view,insets)->{
            androidx.core.graphics.Insets bars=insets.getInsets(androidx.core.view.WindowInsetsCompat.Type.systemBars());
            androidx.core.graphics.Insets ime=insets.getInsets(androidx.core.view.WindowInsetsCompat.Type.ime());
            view.setPadding(bars.left,bars.top,bars.right,Math.max(bars.bottom,ime.bottom));
            return insets;
        });
        LinearLayout header = new LinearLayout(activity);
        header.setPadding(activity.dp(12), activity.dp(12), activity.dp(12), activity.dp(8));
        header.setGravity(android.view.Gravity.CENTER_VERTICAL);
        android.widget.ImageButton backButton=new android.widget.ImageButton(activity);
        backButton.setImageResource(android.R.drawable.ic_menu_revert);backButton.setColorFilter(activity.PALE);backButton.setBackground(activity.bg(0xff29243E,14));backButton.setContentDescription("Volver");backButton.setOnClickListener(v->back.run());
        android.widget.LinearLayout.LayoutParams backPosition=new android.widget.LinearLayout.LayoutParams(activity.dp(46),activity.dp(46));backPosition.rightMargin=activity.dp(12);header.addView(backButton,backPosition);
        TextView heading = activity.text(title, 20, activity.INK, true);
        androidx.core.view.ViewCompat.setAccessibilityHeading(heading, true);
        header.addView(heading, new LinearLayout.LayoutParams(0, -2, 1));
        screen.addView(header);
        ScrollView scroll = new ScrollView(activity);
        scroll.setFillViewport(true);
        body = activity.vertical();
        body.setPadding(activity.dp(16), 0, activity.dp(16), activity.dp(20));
        status = activity.text("", 14, activity.MUTED, false);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        scroll.addView(body);
        screen.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));
    }

    final void show() { activity.showInstallerPage(this); androidx.core.view.ViewCompat.requestApplyInsets(screen); }
    final boolean active() { return activity.current(session) && (embedded ? activity.installerPage==null && activity.dashboardAuthenticated && "Inicio".equals(activity.tab) && body.getParent()==activity.body : activity.installerPage == this); }

    final boolean call(String route, JSONObject payload, Result result) {
        if (pending || !active()) return false;
        pending = true;
        new Thread(() -> {
            JSONObject value = null;
            String error = null;
            try { value = activity.request(route, payload, session); }
            catch (Exception failure) { error = failure.getMessage(); }
            JSONObject response = value;
            String message = error;
            activity.runOnUiThread(() -> {
                pending = false;
                if (!active()) return;
                status.setText(message == null ? "" : message);
                result.accept(response);
            });
        }, "tars-installer-api").start();
        return true;
    }
}
