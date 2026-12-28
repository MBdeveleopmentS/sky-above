package app.sky.observatory;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.PowerManager;
import android.util.Log;
import java.util.Map;
import java.util.TimeZone;

/** Rain alerts while the app is closed. Off until the user turns them on: each look wakes the phone and uses a little battery and data. */
final class RainWatch {
    static final String LOOK = "app.sky.observatory.RAIN", CHANNEL = "rain";

    private RainWatch() {}

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("rain", Context.MODE_PRIVATE); }

    static boolean on(Context c) { return prefs(c).getBoolean("on", false); }

    /** cfg: {on, lang, place, tz, from, to, off: [[start, end]]}. Looks at once when it has just been turned on. */
    static void config(final Context c, String cfg) {
        Map<String, Object> m = Json.map(Json.parse(cfg));
        final boolean was = on(c), on = Json.yes(m.get("on"));
        if (m.containsKey("lat")) Feeds.setPlace(c, Json.num(m.get("lat"), 999), Json.num(m.get("lon"), 999));
        prefs(c).edit().putBoolean("on", on).putString("cfg", cfg).commit();
        if (!on) { stop(c); return; }
        if (!was) prefs(c).edit().remove("told").remove("dry").remove("seen").remove("next").commit();
        if (!was) new Thread("sky-rain") { @Override public void run() { look(c); } }.start();
        else rearm(c);
    }

    private static PendingIntent wake(Context c) {
        return PendingIntent.getBroadcast(c, 3, new Intent(c, AlertReceiver.class).setAction(LOOK), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void stop(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.cancel(wake(c));
    }

    /** After a restart, an update or a force-stop there are no alarms left. */
    static void rearm(Context c) {
        if (!on(c)) return;
        long now = System.currentTimeMillis(), next = prefs(c).getLong("next", 0);
        arm(c, next < now + 60000 || next > now + 13 * 3600000L ? now + 60000 : next);
    }

    private static void arm(Context c, long at) {
        prefs(c).edit().putLong("next", at).commit();
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        try {
            if (am != null) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, wake(c)); // also while the phone sleeps; no special permission
        } catch (RuntimeException e) {
            Log.w("Sky", "rain alarm", e);
        }
    }

    /** One look at the radar. Runs on a thread of its own. */
    static synchronized void look(Context c) {
        if (!on(c)) return;
        SharedPreferences p = prefs(c);
        long now = System.currentTimeMillis();
        arm(c, now + 20 * 60000L); // should this look be cut short, there is another
        Map<String, Object> cfg = Json.map(Json.parse(p.getString("cfg", "{}")));
        String z = Json.str(cfg.get("tz"));
        TimeZone tz = z.isEmpty() ? TimeZone.getDefault() : TimeZone.getTimeZone(z);
        long quiet = RainRule.silentUntil(now, tz, (int) Json.num(cfg.get("from"), 0), (int) Json.num(cfg.get("to"), 0), cfg.get("off"));
        if (quiet > now) { arm(c, quiet + 60000); return; }
        RainRule.Memory m = new RainRule.Memory();
        m.told = p.getBoolean("told", false);
        m.dryAt = p.getLong("dry", 0);
        m.seen = p.getLong("seen", 0);
        Map<String, Object> r = Feeds.radar(c, 4 * 60000L);
        now = System.currentTimeMillis();
        int what = RainRule.step(m, r, now);
        if (what != RainRule.NOTHING && on(c)) {
            String[] s = RainRule.words(r, what, !"en".equals(cfg.get("lang")), Json.str(cfg.get("place")), tz, now);
            Alerts.post(c, CHANNEL, "rain", s[0], s[1], "skyabove://view/weather", now, 90 * 60000L);
        }
        p.edit().putBoolean("told", m.told).putLong("dry", m.dryAt).putLong("seen", m.seen).putString("state", Json.str(r.get("state"))).commit();
        arm(c, now + RainRule.next(m, r) * 60000L);
        Widgets.redraw(c, "forecast", "days", "rain");
    }

    /** For the settings page. free: Android does not hold this app back to save battery. */
    static Map<String, Object> state(Context c) {
        PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
        return Pure.map("on", on(c), "can", Alerts.can(c, CHANNEL), "free", pm != null && pm.isIgnoringBatteryOptimizations(c.getPackageName()), "state", prefs(c).getString("state", ""), "seen", prefs(c).getLong("seen", 0),
            "sdk", Build.VERSION.SDK_INT);
    }
}
