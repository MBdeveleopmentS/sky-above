package app.sky.observatory;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** What Android says about an installation that Updates asked for. */
public final class UpdateReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) { Updates.result(c, i); }
}
