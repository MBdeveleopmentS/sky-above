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
        if (!Widgets.any(c, "forecast", "rain")) return;
        JobScheduler s = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        try {
            if (s != null) s.schedule(new JobInfo.Builder(ID, new ComponentName(c, Refresh.class)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).build());
        } catch (RuntimeException e) {
            Log.w("Sky", "refresh", e);
        }
    }

    static void now(Context c) {
        Feeds.weather(c, 55 * 60000L);
        Feeds.radar(c, 9 * 60000L);
    }

    @Override public boolean onStartJob(final JobParameters p) {
        new Thread("sky-refresh") {
            @Override public void run() {
                now(getApplicationContext());
                Widgets.redraw(getApplicationContext(), "forecast", "rain");
                jobFinished(p, false);
            }
        }.start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters p) { return false; }
}
