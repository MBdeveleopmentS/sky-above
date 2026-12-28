package app.sky.observatory;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Alarm wake-ups, reboot and app update. */
public final class AlertReceiver extends BroadcastReceiver {
    static final String WAKE = "app.sky.observatory.WAKE";

    @Override public void onReceive(Context c, Intent i) {
        String a = i == null ? null : i.getAction();
        boolean again = Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a);
        if (WAKE.equals(a) || again) Alerts.run(c);
        if (again) RainWatch.rearm(c);
        if (!RainWatch.LOOK.equals(a)) return;
        final Context app = c.getApplicationContext();
        final PendingResult done = goAsync(); // the phone stays awake until this is finished
        new Thread("sky-rain") {
            @Override public void run() {
                try { RainWatch.look(app); } finally { done.finish(); }
            }
        }.start();
    }
}
