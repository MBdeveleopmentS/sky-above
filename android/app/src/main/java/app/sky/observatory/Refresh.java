package app.sky.observatory;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.util.Log;

/** Fetches the forecast and the radar for the widgets that show them, and draws again. Runs only when such a widget is on the home screen. */
public final class Refresh extends JobService {
    private static final int ID = 71;

    static void soon(Context c) {
        if (!Widgets.any(c, "forecast", "days", "rain")) return;
        JobScheduler s = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        try {
            if (s != null) s.schedule(new JobInfo.Builder(ID, new ComponentName(c, Refresh.class)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).build());
        } catch (RuntimeException e) {
            Log.w("Sky", "refresh", e);
        }
    }

    static void now(Context c) { now(c, 0); }

    /** Both at the same time. limit: the oldest that is good enough, 0 for the usual. True when the forecast is that fresh afterwards. */
    static boolean now(final Context c, final long limit) {
        Thread t = new Thread("sky-radar") { @Override public void run() { Feeds.radar(c, limit > 0 ? limit : 9 * 60000L); } };
        t.start();
        Feeds.weather(c, limit > 0 ? limit : 55 * 60000L);
        try { t.join(30000); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        return limit == 0 || System.currentTimeMillis() - Json.num(Kept.read(c, Kept.WEATHER).get("got"), 0) < limit + 40000;
    }

    @Override public boolean onStartJob(final JobParameters p) {
        new Thread("sky-refresh") {
            @Override public void run() {
                now(getApplicationContext());
                Widgets.redraw(getApplicationContext(), "forecast", "days", "rain");
                jobFinished(p, false);
            }
        }.start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters p) { return false; }
}
