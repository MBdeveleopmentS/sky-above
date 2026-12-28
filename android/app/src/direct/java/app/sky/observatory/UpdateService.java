package app.sky.observatory;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Log;

/**
 * Downloads a new version that the user approved. A foreground service: it goes on after the app is left and with battery saving on, and the
 * notification shows it all the while. Nothing else in the app works this way.
 */
public final class UpdateService extends Service {
    private static final String CHANNEL = "update", STOP = "app.sky.observatory.STOP_UPDATE";
    private static final int BUSY = 91, DONE = 92;
    private static volatile UpdateService live;
    private volatile boolean stopped, ended;
    private PowerManager.WakeLock awake;

    /** Only while the app is on the screen; Android refuses otherwise. */
    static boolean start(Context c) {
        if (live != null) return true;
        try {
            c.startForegroundService(new Intent(c, UpdateService.class));
            return true;
        } catch (RuntimeException e) {
            Log.w("Sky", "update service", e);
            return false;
        }
    }

    static boolean running() { return live != null; }

    static void clearDone(Context c) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(DONE);
    }

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public int onStartCommand(Intent i, int flags, int id) {
        if (i != null && STOP.equals(i.getAction())) {
            stopped = true;
            Updates.stopped(this);
            if (live == null) stopSelf();
            return START_NOT_STICKY;
        }
        Notification n = busy(Updates.percent(), false);
        if (Build.VERSION.SDK_INT >= 29) startForeground(BUSY, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        else startForeground(BUSY, n);
        if (live != null) return START_NOT_STICKY;
        live = this;
        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            awake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sky:update");
            awake.acquire(3 * 3600000L);
        }
        new Thread("sky-update") {
            @Override public void run() {
                boolean ready = false;
                try {
                    ready = Updates.fetch(UpdateService.this);
                } finally {
                    end(ready);
                }
            }
        }.start();
        return START_NOT_STICKY;
    }

    boolean stopped() { return stopped; }

    /** Android ends such work after six hours in a day. The part stays, and the next opening goes on from it. */
    @Override public void onTimeout(int id, int type) {
        stopped = true;
        end(false);
    }

    private synchronized void end(boolean ready) {
        if (ended) return;
        ended = true;
        live = null;
        stopForeground(Service.STOP_FOREGROUND_REMOVE);
        if (awake != null && awake.isHeld()) awake.release();
        if (ready && !Updates.seen()) done();
        stopSelf();
    }

    @Override public void onDestroy() {
        stopped = true;
        live = live == this ? null : live;
        if (awake != null && awake.isHeld()) awake.release();
        super.onDestroy();
    }

    // ---- notifications ----

    void show(int percent, boolean waiting) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm != null && !ended) nm.notify(BUSY, busy(percent, waiting));
    }

    private Notification.Builder base() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm != null) Alerts.channel(this, nm, CHANNEL, R.string.update_name, R.string.update_desc, NotificationManager.IMPORTANCE_LOW);
        return new Notification.Builder(this, CHANNEL).setSmallIcon(R.drawable.ic_notify).setContentIntent(Alerts.open(this, BUSY, null));
    }

    private Notification busy(int percent, boolean waiting) {
        Notification.Builder b = base().setContentTitle(Msg.get(this, R.string.update_busy).replace("%s", Updates.version())).setOngoing(true).setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_PROGRESS)
            .setContentText(waiting ? Msg.get(this, R.string.update_wait) : percent + "%").setProgress(100, percent, waiting);
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, UpdateService.class).setAction(STOP), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return b.addAction(new Notification.Action.Builder(null, Msg.get(this, R.string.update_stop), stop).build()).build();
    }

    private void done() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        try {
            if (nm != null) nm.notify(DONE, base().setContentTitle(Msg.get(this, R.string.update_ready).replace("%s", Updates.version())).setContentText(Msg.get(this, R.string.update_tap)).setAutoCancel(true).build());
        } catch (RuntimeException e) {
            Log.w("Sky", "update notification", e);
        }
    }
}
