package app.sky.observatory;

import android.Manifest;
import android.content.Context;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import java.util.List;

/**
 * One position request at a time, UI thread only. Several "location" events may follow one request:
 * a recent stored position at once, then better live fixes, the last one marked final.
 */
final class Locator implements LocationListener {
    static final String[] PERMS = {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION};
    private static final long LIMIT_MS = 30000, RECENT_MS = 30 * 60000L;
    private static final float GOOD_M = 30;

    private final MainActivity activity;
    private final Emitter out;
    private final Handler main = new Handler(Looper.getMainLooper());
    private LocationManager lm;
    private boolean running;
    private Location best;

    Locator(MainActivity a, Emitter out) {
        activity = a;
        this.out = out;
    }

    void request() {
        if (activity.has(PERMS[1])) { begin(); return; } // approximate is enough; do not nag for precise
        activity.withPermissions(PERMS, new Runnable() {
            @Override public void run() { begin(); }
        });
    }

    private void begin() {
        if (running) return;
        if (!activity.has(PERMS[0]) && !activity.has(PERMS[1])) { error("denied", R.string.loc_denied); return; }
        lm = (LocationManager) activity.getSystemService(Context.LOCATION_SERVICE);
        if (lm == null) { error("none", R.string.loc_none); return; }
        best = null;
        boolean any = false;
        List<String> all = lm.getAllProviders();
        for (String p : new String[] {LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER, "fused"}) {
            try {
                if (!all.contains(p) || !lm.isProviderEnabled(p)) continue;
                lm.requestLocationUpdates(p, 1000, 0, this, Looper.getMainLooper());
                any = true;
            } catch (RuntimeException ignored) { /* approximate permission: GPS is refused on Android 8-11 */ }
        }
        Location last = last();
        if (!any) {
            if (last != null) send(last, "last", true);
            else error("off", R.string.loc_off);
            return;
        }
        running = true;
        if (last != null && System.currentTimeMillis() - last.getTime() < RECENT_MS) send(last, "last", false);
        main.postDelayed(limit, LIMIT_MS);
    }

    private Location last() {
        Location r = null;
        for (String p : lm.getAllProviders()) {
            try {
                Location l = lm.getLastKnownLocation(p);
                if (l != null && (r == null || l.getTime() > r.getTime())) r = l;
            } catch (RuntimeException ignored) { /* not permitted for this provider */ }
        }
        return r;
    }

    private final Runnable limit = new Runnable() {
        @Override public void run() {
            if (!running) return;
            stop();
            if (best != null) { send(best, best.getProvider(), true); return; }
            Location l = last();
            if (l != null) send(l, "last", true);
            else error("timeout", R.string.loc_none);
        }
    };

    void stop() {
        main.removeCallbacks(limit);
        if (running && lm != null) {
            try { lm.removeUpdates(this); } catch (RuntimeException ignored) { /* permission withdrawn meanwhile */ }
        }
        running = false;
    }

    /** Leaving the screen ends the search with whatever is known. */
    void onStop() {
        if (running) limit.run();
    }

    @Override public void onLocationChanged(Location l) {
        if (!running || l == null) return;
        if (best != null && l.hasAccuracy() && best.hasAccuracy() && l.getAccuracy() >= best.getAccuracy()) return;
        best = l;
        boolean done = l.hasAccuracy() && l.getAccuracy() <= GOOD_M;
        if (done) stop();
        send(l, l.getProvider(), done);
    }

    private void send(Location l, String source, boolean last) {
        out.emit("location", "lat", l.getLatitude(), "lon", l.getLongitude(),
            "alt", l.hasAltitude() ? l.getAltitude() : null, "acc", l.hasAccuracy() ? l.getAccuracy() : null,
            "time", l.getTime(), "source", source, "final", last);
    }

    private void error(String code, int msg) {
        out.emit("location", "error", code, "message", Msg.get(activity, msg), "final", true);
    }

    @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
    @Override public void onProviderEnabled(String provider) {}
    @Override public void onProviderDisabled(String provider) {}
}
