package app.sky.observatory;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.hardware.GeomagneticField;
import android.net.Uri;
import android.os.Build;
import android.os.Vibrator;
import android.provider.Settings;
import android.util.Log;
import android.webkit.JavascriptInterface;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

/** window.Native. Methods run on the WebView's own thread, never on the UI thread, and answer at once. */
public final class Bridge {
    private final MainActivity a;
    private final Emitter out;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    /** False while anything but our own page is in the main frame. */
    volatile boolean trusted = true;

    Bridge(MainActivity a, Emitter out) {
        this.a = a;
        this.out = out;
    }

    void destroy() { io.shutdown(); }

    // ---- device ----

    @SuppressWarnings("deprecation")
    @JavascriptInterface public String info() {
        if (!trusted) return "{}";
        List<Object> cams = new ArrayList<Object>();
        for (Cameras.Cam c : Cameras.list(a)) cams.add(c.json);
        String version = "";
        int code = 0;
        try {
            PackageInfo p = a.getPackageManager().getPackageInfo(a.getPackageName(), 0);
            version = p.versionName;
            code = p.versionCode;
        } catch (Exception ignored) { /* our own package is always there */ }
        Map<String, Object> m = Pure.map("sdk", Build.VERSION.SDK_INT, "model", Build.MANUFACTURER + " " + Build.MODEL, "version", version, "code", code,
            "sensors", a.sensors.available(), "cameras", cams, "insets", a.insets());
        return Pure.json(m);
    }

    /** What the user allows now; read each time, since it can change in the phone's settings. */
    @JavascriptInterface public String perms() {
        if (!trusted) return "{}";
        return Pure.json(Pure.map("location", a.has(Manifest.permission.ACCESS_COARSE_LOCATION) || a.has(Manifest.permission.ACCESS_FINE_LOCATION),
            "camera", a.has(Manifest.permission.CAMERA), "notify", Alerts.can(a)));
    }

    /** Opens this app's page in the phone's settings. */
    @JavascriptInterface public void appSettings() {
        if (trusted) ui(new Runnable() {
            @Override public void run() {
                try {
                    a.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", a.getPackageName(), null)));
                } catch (ActivityNotFoundException e) {
                    Log.w("Sky", "no settings page");
                }
            }
        });
    }

    /** True while another "back" would leave the app: Android then shows its own preview. */
    @JavascriptInterface public void atRoot(final boolean yes) {
        if (trusted) ui(new Runnable() { @Override public void run() { a.atRoot(yes); } });
    }

    @JavascriptInterface public String systemInfo() { return trusted ? Phone.info(a) : "{}"; }

    @JavascriptInterface public String raw() { return trusted ? a.sensors.raw() : "{}"; }

    @JavascriptInterface public void startSensors(double hz) {
        if (!trusted) return;
        a.sensors.start(hz > 0 ? (int) Math.round(hz) : 60);
        a.lockRotation(true);
    }

    @JavascriptInterface public void stopSensors() {
        if (!trusted) return;
        a.sensors.stop();
        a.lockRotation(false);
    }

    @JavascriptInterface public void requestLocation() {
        if (trusted) ui(new Runnable() { @Override public void run() { a.locator.request(); } });
    }

    @JavascriptInterface public double declination(double lat, double lon, double alt) {
        double h = Double.isNaN(alt) ? 0 : alt;
        return new GeomagneticField((float) lat, (float) lon, (float) h, System.currentTimeMillis()).getDeclination();
    }

    // ---- camera ----

    @JavascriptInterface public void capture(String json) { if (trusted) a.camera.capture(json == null ? "" : json); }

    @JavascriptInterface public void cancelCapture() { if (trusted) a.camera.cancel(); }

    // ---- alerts ----

    /** How many alerts are now pending, -1 when the list could not be read. */
    @JavascriptInterface public int schedule(String json) { return trusted ? Alerts.replace(a.getApplicationContext(), json == null ? "[]" : json) : -1; }

    @JavascriptInterface public boolean canNotify() { return trusted && Alerts.can(a); }

    @JavascriptInterface public void notifyPermission() {
        if (!trusted) return;
        final Runnable answer = new Runnable() {
            @Override public void run() { out.emit("perm", "name", "notify", "granted", Alerts.can(a)); }
        };
        if (Build.VERSION.SDK_INT >= 33) a.withPermissions(new String[] {"android.permission.POST_NOTIFICATIONS"}, answer);
        else answer.run();
    }

    // ---- new versions; the Google Play version answers {"on":false} ----

    @JavascriptInterface public String updateState() { return trusted ? a.updates.state() : "{}"; }

    @JavascriptInterface public void updateCheck() { if (trusted) a.updates.check(true); }

    @JavascriptInterface public void updateInstall() { if (trusted) a.updates.install(); }

    @JavascriptInterface public void updateConfig(boolean auto, boolean wifi) { if (trusted) a.updates.config(auto, wifi); }

    @JavascriptInterface public void updateHold(boolean on) { if (trusted) a.updates.hold(on); }

    // ---- network ----

    @JavascriptInterface public void http(String id, String url) { if (trusted) a.net.get(id, url); }

    // ---- screen ----

    @JavascriptInterface public void brightness(final double v) {
        if (trusted) ui(new Runnable() { @Override public void run() { a.brightness(v); } });
    }

    @JavascriptInterface public void keepOn(final boolean on) {
        if (trusted) ui(new Runnable() { @Override public void run() { a.keepOn(on); } });
    }

    @JavascriptInterface public void setLang(String lang) { if (trusted) Msg.setLang(a, lang); }

    @SuppressWarnings("deprecation")
    @JavascriptInterface public void vibrate(double ms) {
        if (!trusted || !(ms >= 1)) return;
        Vibrator v = (Vibrator) a.getSystemService(Context.VIBRATOR_SERVICE);
        if (v != null && v.hasVibrator()) v.vibrate((long) Math.min(2000, ms));
    }

    // ---- speech ----

    @JavascriptInterface public void speak(final String text, final String lang, final double rate) {
        if (trusted) ui(new Runnable() { @Override public void run() { a.speech.speak(text, lang, rate); } });
    }

    @JavascriptInterface public void stopSpeaking() {
        if (trusted) ui(new Runnable() { @Override public void run() { a.speech.stop(); } });
    }

    // ---- files; the outcome arrives as event "saved" ----

    private interface Source { InputStream open() throws IOException; }

    @JavascriptInterface public void saveToGallery(String name) {
        if (!trusted) return;
        final File f = Files.photo(a, name);
        if (f == null || !f.isFile()) { saved("gallery", name, "missing", R.string.save_failed); return; }
        publish("gallery", f.getName(), Pure.mime(f.getName()), true, new Source() {
            @Override public InputStream open() throws IOException { return Files.open(f); }
        });
    }

    @JavascriptInterface public void saveExport(String name, String mime, final String base64) {
        if (!trusted) return;
        String n = Pure.exportName(name), m = type(mime, n);
        publish("export", n, m, m.startsWith("image/") && !"image/svg+xml".equals(m), new Source() { // pictures belong in the gallery
            @Override public InputStream open() { return Files.fromBase64(base64); }
        });
    }

    @JavascriptInterface public void shareExport(String name, String mime, final String base64) {
        if (!trusted) return;
        final String n = Pure.exportName(name), type = type(mime, n);
        work("share", n, new Job() {
            @Override public void run() throws IOException {
                final Uri u = Files.stage(a, Files.fromBase64(base64), n);
                ui(new Runnable() {
                    @Override public void run() {
                        try {
                            Files.share(a, u, type);
                            saved("share", n, null, 0);
                        } catch (ActivityNotFoundException e) {
                            saved("share", n, "no_app", R.string.no_app);
                        }
                    }
                });
            }
        });
    }

    @JavascriptInterface public boolean deleteFile(String name) {
        if (!trusted) return false;
        File f = Files.photo(a, name);
        return f != null && f.isFile() && f.delete();
    }

    private static String type(String mime, String name) {
        return mime != null && mime.matches("[a-zA-Z0-9.+-]+/[a-zA-Z0-9.+-]+") ? mime : Pure.mime(name);
    }

    private interface Job { void run() throws IOException; }

    private void work(final String op, final String name, final Job job) {
        try {
            io.execute(new Runnable() {
                @Override public void run() {
                    try {
                        job.run();
                    } catch (IOException e) {
                        Log.w("Sky", op, e);
                        saved(op, name, "io", R.string.save_failed);
                    } catch (RuntimeException e) {
                        Log.w("Sky", op, e);
                        saved(op, name, "io", R.string.save_failed);
                    } catch (OutOfMemoryError e) {
                        saved(op, name, "memory", R.string.save_failed);
                    }
                }
            });
        } catch (RejectedExecutionException ignored) { /* the activity is closing */ }
    }

    private void publish(final String op, final String name, final String mime, final boolean gallery, final Source src) {
        final Runnable go = new Runnable() {
            @Override public void run() {
                work(op, name, new Job() {
                    @Override public void run() throws IOException {
                        Files.publish(a, src.open(), name, mime, gallery);
                        saved(op, name, null, 0);
                    }
                });
            }
        };
        if (Build.VERSION.SDK_INT > Files.PRE_SCOPED_MAX) { go.run(); return; }
        a.withPermissions(new String[] {Manifest.permission.WRITE_EXTERNAL_STORAGE}, new Runnable() {
            @Override public void run() {
                if (a.has(Manifest.permission.WRITE_EXTERNAL_STORAGE)) go.run();
                else saved(op, name, "denied", R.string.storage_denied);
            }
        });
    }

    private void saved(String op, String name, String error, int msg) {
        out.emit("saved", "op", op, "name", name, "ok", error == null, "error", error, "message", error == null ? null : Msg.get(a, msg));
    }

    private void ui(Runnable r) { a.runOnUiThread(r); }
}
