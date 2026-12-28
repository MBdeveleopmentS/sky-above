package app.sky.observatory;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.util.Log;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Pending alerts live in SharedPreferences; only the next wake-up is ever registered with Android.
 * All alarms are inexact, which needs no special permission.
 */
final class Alerts {
    private static final String CHANNEL = "sky";
    private static final long EARLY_MS = 5000, STALE_MS = 60 * 60000L;

    private Alerts() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("alerts", Context.MODE_PRIVATE);
    }

    private static JSONArray load(Context c) {
        try {
            return new JSONArray(prefs(c).getString("list", "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    /** Replaces the whole list. Returns how many alerts are pending, or -1 for unreadable input. */
    static synchronized int replace(Context c, String json) {
        run(c); // an alarm may be late: show what is already due before the old list goes away
        JSONArray keep = new JSONArray();
        try {
            JSONArray in = new JSONArray(json);
            long now = System.currentTimeMillis();
            for (int i = 0; i < in.length(); i++) {
                JSONObject o = in.getJSONObject(i);
                if (o.getLong("at") > now) keep.put(o);
            }
        } catch (JSONException e) {
            return -1;
        }
        prefs(c).edit().putString("list", keep.toString()).commit();
        arm(c, keep);
        return keep.length();
    }

    /** Shows what is due and registers the next wake-up. Called by the alarm, after boot, after an update and at start. */
    static synchronized void run(Context c) {
        JSONArray all = load(c), keep = new JSONArray();
        long now = System.currentTimeMillis();
        for (int i = 0; i < all.length(); i++) {
            JSONObject o = all.optJSONObject(i);
            if (o == null) continue;
            long at = o.optLong("at");
            if (at > now + EARLY_MS) keep.put(o);
            else if (now - at < STALE_MS) show(c, o);
        }
        if (keep.length() != all.length()) prefs(c).edit().putString("list", keep.toString()).commit();
        arm(c, keep);
    }

    private static PendingIntent wake(Context c, int slot) {
        return PendingIntent.getBroadcast(c, slot, new Intent(c, AlertReceiver.class).setAction(AlertReceiver.WAKE),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void arm(Context c, JSONArray list) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        long next = Long.MAX_VALUE;
        for (int i = 0; i < list.length(); i++) {
            JSONObject o = list.optJSONObject(i);
            if (o != null) next = Math.min(next, o.optLong("at", Long.MAX_VALUE));
        }
        try {
            if (next == Long.MAX_VALUE) {
                am.cancel(wake(c, 1));
                am.cancel(wake(c, 2));
                return;
            }
            long now = System.currentTimeMillis();
            // Works in Doze, but may be late in proportion to its lead time, hence the halving.
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, Pure.nextWake(now, next), wake(c, 1));
            // Bounded lateness while the phone is awake. Ten minutes is the shortest window Android 12+ honours.
            am.setWindow(AlarmManager.RTC_WAKEUP, Math.max(now, next), 10 * 60000L, wake(c, 2));
        } catch (RuntimeException e) {
            Log.w("Sky", "alarm not set", e);
        }
    }

    // ---- notifications ----

    /** Permission, app switch and channel switch all on. */
    static boolean can(Context c) {
        if (Build.VERSION.SDK_INT >= 33
            && c.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED) return false;
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return false;
        try {
            if (!(Boolean) NotificationManager.class.getMethod("areNotificationsEnabled").invoke(nm)) return false;
            Object ch = NotificationManager.class.getMethod("getNotificationChannel", String.class).invoke(nm, CHANNEL);
            return ch == null || (Integer) ch.getClass().getMethod("getImportance").invoke(ch) != 0;
        } catch (Exception e) {
            return true;
        }
    }

    private static void channel(Context c, NotificationManager nm) throws Exception {
        Class<?> k = Class.forName("android.app.NotificationChannel");
        Object ch = k.getConstructor(String.class, CharSequence.class, int.class)
            .newInstance(CHANNEL, Msg.get(c, R.string.channel_name), 4 /* IMPORTANCE_HIGH */);
        k.getMethod("setDescription", String.class).invoke(ch, Msg.get(c, R.string.channel_desc));
        NotificationManager.class.getMethod("createNotificationChannel", k).invoke(nm, ch);
    }

    private static void show(Context c, JSONObject o) {
        try {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            channel(c, nm);
            String id = o.optString("id"), body = o.optString("body"), link = Pure.safeLink(o.optString("link"));
            Intent open = new Intent(c, MainActivity.class).setAction(link == null ? Intent.ACTION_MAIN : Intent.ACTION_VIEW)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            if (link != null) open.setData(Uri.parse(link));
            int n = id.hashCode();
            PendingIntent tap = PendingIntent.getActivity(c, n, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            Notification.Builder b = Notification.Builder.class.getConstructor(Context.class, String.class).newInstance(c, CHANNEL);
            b.setSmallIcon(R.drawable.ic_notify)
                .setContentTitle(o.optString("title", Msg.get(c, R.string.app_name)))
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setCategory(Notification.CATEGORY_EVENT)
                .setWhen(o.optLong("at")).setShowWhen(true)
                .setAutoCancel(true)
                .setContentIntent(tap);
            nm.notify(n, b.build());
        } catch (Exception e) {
            Log.w("Sky", "notification not shown", e);
        }
    }
}
