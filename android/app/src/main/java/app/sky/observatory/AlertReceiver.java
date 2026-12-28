package app.sky.observatory;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Alarm wake-ups, reboot and app update all lead to the same place. */
public final class AlertReceiver extends BroadcastReceiver {
    static final String WAKE = "app.sky.observatory.WAKE";

    @Override public void onReceive(Context c, Intent i) {
        String a = i == null ? null : i.getAction();
        if (WAKE.equals(a) || Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) Alerts.run(c);
    }
}
