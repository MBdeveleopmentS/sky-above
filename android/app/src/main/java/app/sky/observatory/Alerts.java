package app.sky.observatory;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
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

    static boolean can(Context c) { return can(c, CHANNEL); }

    /** Permission, app switch and channel switch all on. */
    static boolean can(Context c, String channel) {
        if (Build.VERSION.SDK_INT >= 33
            && c.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED) return false;
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || !nm.areNotificationsEnabled()) return false;
        NotificationChannel ch = nm.getNotificationChannel(channel);
        return ch == null || ch.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    static void channel(Context c, NotificationManager nm, String id, int name, int desc, int importance) {
        NotificationChannel ch = new NotificationChannel(id, Msg.get(c, name), importance);
        ch.setDescription(Msg.get(c, desc));
        nm.createNotificationChannel(ch);
    }

    /** Opens the app, at the link when there is one. */
    static PendingIntent open(Context c, int n, String to) {
        String link = Pure.safeLink(to);
        Intent i = new Intent(c, MainActivity.class).setAction(link == null ? Intent.ACTION_MAIN : Intent.ACTION_VIEW)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (link != null) i.setData(Uri.parse(link));
        return PendingIntent.getActivity(c, n, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void show(Context c, JSONObject o) {
        post(c, CHANNEL, o.optString("id"), o.optString("title", Msg.get(c, R.string.app_name)), o.optString("body"), o.optString("link"), o.optLong("at"), 0);
    }

    /** life: how long it stays, 0 for ever. */
    static void post(Context c, String channel, String id, String title, String body, String link, long when, long life) {
        try {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            boolean rain = channel.equals(RainWatch.CHANNEL);
            channel(c, nm, channel, rain ? R.string.rain_name : R.string.channel_name, rain ? R.string.rain_desc : R.string.channel_desc, NotificationManager.IMPORTANCE_HIGH);
            int n = id.hashCode();
            Notification.Builder b = new Notification.Builder(c, channel);
            b.setSmallIcon(R.drawable.ic_notify)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setCategory(Notification.CATEGORY_EVENT)
                .setWhen(when).setShowWhen(true)
                .setAutoCancel(true)
                .setContentIntent(open(c, n, link));
            if (life > 0) b.setTimeoutAfter(life);
            nm.notify(n, b.build());
        } catch (RuntimeException e) {
            Log.w("Sky", "notification not shown", e);
        }
    }
}
