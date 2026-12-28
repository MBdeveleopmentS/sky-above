package app.sky.observatory;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.ConnectivityManager;
import android.os.Build;
import android.util.Log;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.HashSet;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Keeps the GitHub version up to date. Every opening looks for a new version and the page asks whether to download it. After a yes,
 * UpdateService downloads it, also when the app is left; then Android's own installation window opens. Someone who says no is asked
 * again a day later. Android itself refuses a package that is not signed with this app's key.
 */
final class Updates {
    private static final long AGAIN_MS = 30 * 60000L, NO_MS = 24 * 3600000L, GIVE_UP_MS = 60 * 60000L;
    private static volatile Updates live;
    // what is known of the new version; outlives the activity, since the download does
    private static volatile String state = "idle", version = "", notes = "{}", url = "", sha = "";
    private static volatile long size;
    private static volatile int code, percent;

    private final MainActivity a;
    private final Emitter out;
    private final Context ctx;
    private final SharedPreferences prefs;
    private final File dir;
    private final ExecutorService work = Executors.newSingleThreadExecutor();
    private volatile boolean closed, visible, byHand, again;
    private long checkedAt = -AGAIN_MS;

    Updates(MainActivity a, Emitter out) {
        this.a = a;
        this.out = out;
        ctx = a.getApplicationContext();
        prefs = prefs(ctx);
        dir = dir(ctx);
        live = this;
    }

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("update", Context.MODE_PRIVATE); }

    private static File dir(Context c) { return new File(c.getCacheDir(), "update"); }

    // ---- called by the app ----

    void onStart() {
        visible = true;
        UpdateService.clearDone(ctx);
        if (again) { again = false; install(); }
        if (UpdateService.running() || "ready".equals(state)) set(state); // it went on while the app was away
        else if (prefs.getBoolean("auto", true) && android.os.SystemClock.elapsedRealtime() - checkedAt >= AGAIN_MS) check(false);
    }

    void onStop() { visible = false; }

    void destroy() {
        closed = true;
        if (live == this) live = null;
        work.shutdown();
    }

    void config(boolean auto, boolean wifi) {
        prefs.edit().putBoolean("auto", auto).putBoolean("wifi", wifi).apply();
        if (auto && !"ready".equals(state) && !"available".equals(state)) check(false);
    }

    String state() {
        return Pure.json(Pure.map("on", true, "repo", Channel.REPO, "auto", prefs.getBoolean("auto", true), "wifi", prefs.getBoolean("wifi", false), "state", state, "version", version,
            "code", code, "percent", percent, "size", size, "metered", metered(ctx), "notes", notes, "ask", ask()));
    }

    static int percent() { return percent; }

    static String version() { return version; }

    /** Whether the app is on the screen. */
    static boolean seen() { Updates u = live; return u != null && u.visible; }

    /** Whether the page may ask by itself: not within a day of a "no" to the same version, and on mobile data not when the user prefers Wi-Fi. */
    private boolean ask() {
        long since = System.currentTimeMillis() - prefs.getLong("noAt", 0);
        if (prefs.getInt("no", 0) == code && since >= 0 && since < NO_MS) return false;
        return "ready".equals(state) || "available".equals(state) && !(prefs.getBoolean("wifi", false) && metered(ctx));
    }

    void check(final boolean byUser) {
        if (UpdateService.running() || "checking".equals(state)) return;
        checkedAt = android.os.SystemClock.elapsedRealtime();
        run(new Runnable() { @Override public void run() { look(byUser); } });
    }

    void install() { run(new Runnable() { @Override public void run() { commit(); } }); }

    /** The user said yes. On mobile data that is a yes to mobile data too. */
    void download() {
        if (code == 0 || url.isEmpty()) { check(true); return; }
        prefs.edit().putInt("yes", code).putBoolean("anyNet", metered(ctx)).remove("no").remove("noAt").commit();
        begin();
    }

    /** The user said: not now. */
    void later() { prefs.edit().putInt("no", code).putLong("noAt", System.currentTimeMillis()).remove("yes").commit(); }

    private void run(Runnable r) {
        try { work.execute(r); } catch (RejectedExecutionException ignored) { /* closing */ }
    }

    private void set(String s) {
        state = s;
        tell(byHand);
    }

    private void tell(boolean hand) {
        if (!closed) out.emit("update", "state", state, "version", version, "percent", percent, "size", size, "metered", metered(ctx), "notes", notes, "ask", ask(), "byHand", hand);
    }

    private static void say(String s) {
        state = s;
        Updates u = live;
        if (u != null) u.tell(false);
    }

    // ---- look ----

    private void look(boolean byUser) {
        byHand = byUser;
        if (UpdateService.running()) return;
        set("checking");
        try {
            int mine = own(ctx).versionCode;
            JSONObject j = new JSONObject(Fetch.text(Channel.LIST));
            int c = j.getInt("versionCode");
            String from = j.getString("apk"), sum = j.getString("sha256");
            long all = j.getLong("size");
            if (c <= mine || j.optInt("minSdk", 1) > Build.VERSION.SDK_INT) { clear(null); set("current"); return; }
            if (!Fetch.fromProject(from, Channel.REPO) || !sum.matches("[0-9a-fA-F]{64}") || all < 100000 || all > 300000000L) throw new IOException("bad list");
            code = c;
            url = from;
            sha = sum;
            size = all;
            version = j.getString("versionName");
            JSONObject n = j.optJSONObject("notes");
            notes = n == null ? "{}" : n.toString();
            clear(String.valueOf(c));
            if (new File(dir, c + ".apk").isFile()) { set("ready"); return; }
            percent = (int) (100 * new File(dir, c + ".part").length() / all);
            if (prefs.getInt("yes", 0) == c && visible) { begin(); return; } // approved before, and cut short
            set("available");
        } catch (IOException | JSONException | RuntimeException e) {
            Log.w("Sky", "update: " + e.getMessage());
            set("failed");
        }
    }

    private void begin() {
        if (UpdateService.running()) return;
        set("downloading");
        if (!UpdateService.start(ctx)) set("available");
    }

    // ---- download, in UpdateService ----

    /** The user pressed "stop" in the notification. */
    static void stopped(Context c) { prefs(c).edit().putInt("no", code).putLong("noAt", System.currentTimeMillis()).remove("yes").commit(); }

    /** True when the file is ready to install. A lost connection is tried again for an hour, each time from where it stopped. */
    static boolean fetch(final UpdateService s) {
        final Context c = s.getApplicationContext();
        final int want = code;
        final File done = new File(dir(c), want + ".apk"), part = new File(dir(c), want + ".part");
        long lost = 0;
        int bad = 0, wait = 3;
        try {
            if (want == 0) return false;
            if (!dir(c).isDirectory() && !dir(c).mkdirs()) throw new IOException("no folder");
            if (dir(c).getUsableSpace() < size * 3) throw new IOException("no space");
            say("downloading");
            while (!s.stopped()) {
                long had = part.length();
                try {
                    if (!allowed(c)) throw new IOException("waiting for a network");
                    Fetch.file(url, part, size, sha, new Fetch.Progress() {
                        private long at;
                        @Override public void at(long d, long all) throws IOException {
                            if (s.stopped()) throw new IOException("stopped");
                            int p = (int) (100 * d / all);
                            long now = android.os.SystemClock.elapsedRealtime();
                            if (p == percent || now - at < 700 && p < 100) return;
                            if (now - at > 5000 && !allowed(c)) throw new IOException("waiting for a network");
                            at = now;
                            percent = p;
                            s.show(p, false);
                            say("downloading");
                        }
                    });
                    if (!genuine(c, part, want)) { part.delete(); throw new IOException("not our package"); }
                    if (!part.renameTo(done)) throw new IOException("rename");
                    say("ready");
                    return true;
                } catch (IOException e) {
                    Log.w("Sky", "update: " + e.getMessage());
                    if (s.stopped()) break;
                    if (("checksum".equals(e.getMessage()) || "not our package".equals(e.getMessage())) && ++bad > 1) break; // came whole, twice, and was wrong
                    long now = android.os.SystemClock.elapsedRealtime();
                    if (part.length() > had) { lost = 0; wait = 3; }
                    if (lost == 0) lost = now;
                    if (now - lost > GIVE_UP_MS) break;
                    s.show(percent, true);
                    for (int i = 0; i < wait && !s.stopped(); i++) Thread.sleep(1000);
                    wait = Math.min(60, wait * 2);
                }
            }
        } catch (IOException | RuntimeException e) {
            Log.w("Sky", "update: " + e.getMessage());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        say(prefs(c).getInt("yes", 0) == want ? "failed" : "available");
        return false;
    }

    /** With "only on Wi-Fi", a download that began there waits for it; one approved on mobile data does not. */
    private static boolean allowed(Context c) { return !(prefs(c).getBoolean("wifi", false) && !prefs(c).getBoolean("anyNet", false) && metered(c)); }

    @SuppressWarnings("deprecation")
    private static boolean metered(Context c) {
        ConnectivityManager m = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE);
        return m == null || m.isActiveNetworkMetered();
    }

    private static PackageInfo own(Context c) {
        try {
            return c.getPackageManager().getPackageInfo(c.getPackageName(), signatures());
        } catch (PackageManager.NameNotFoundException e) {
            throw new IllegalStateException(e);
        }
    }

    @SuppressWarnings("deprecation")
    private static int signatures() { return Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES; }

    @SuppressWarnings("deprecation")
    private static Signature[] signers(PackageInfo p) {
        if (Build.VERSION.SDK_INT < 28) return p.signatures;
        return p.signingInfo == null ? null : p.signingInfo.getApkContentsSigners();
    }

    /** Same app, the announced version, the same key. Android checks the key again when it installs. */
    private static boolean genuine(Context c, File f, int want) {
        PackageInfo p = c.getPackageManager().getPackageArchiveInfo(f.getPath(), signatures());
        if (p == null || !c.getPackageName().equals(p.packageName) || p.versionCode != want) return false;
        Signature[] x = signers(p), y = signers(own(c));
        return x != null && y != null && x.length > 0 && new HashSet<Signature>(Arrays.asList(x)).equals(new HashSet<Signature>(Arrays.asList(y)));
    }

    /** Deletes downloads of any other version. */
    private void clear(String keep) {
        File[] l = dir.listFiles();
        if (l != null) for (File f : l) if (keep == null || !f.getName().startsWith(keep + ".")) f.delete();
    }

    // ---- install ----

    private void commit() {
        File f = new File(dir, code + ".apk");
        if (!"ready".equals(state) || !f.isFile()) return;
        if (!visible) { again = true; return; } // back in a moment: onStart goes on
        PackageManager pm = ctx.getPackageManager();
        PackageInstaller pi = pm.getPackageInstaller();
        int id = -1;
        try {
            for (PackageInstaller.SessionInfo s : pi.getMySessions()) pi.abandonSession(s.getSessionId());
            PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            p.setAppPackageName(ctx.getPackageName());
            p.setSize(f.length());
            if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED);
            id = pi.createSession(p);
            try (PackageInstaller.Session s = pi.openSession(id)) {
                try (InputStream in = new FileInputStream(f); OutputStream to = s.openWrite("sky", 0, f.length())) {
                    byte[] buf = new byte[65536];
                    for (int n; (n = in.read(buf)) >= 0; ) to.write(buf, 0, n);
                    s.fsync(to);
                }
                Intent i = new Intent(ctx, UpdateReceiver.class).putExtra("code", code).putExtra("allowed", pm.canRequestPackageInstalls());
                s.commit(PendingIntent.getBroadcast(ctx, id, i, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0)).getIntentSender());
            }
        } catch (IOException | RuntimeException e) {
            Log.w("Sky", "install", e);
            if (id >= 0) try { pi.abandonSession(id); } catch (RuntimeException ignored) { /* already gone */ }
            failed(ctx, code);
        }
    }

    @SuppressWarnings("deprecation")
    static void result(Context c, Intent i) {
        int status = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE), code = i.getIntExtra("code", 0);
        Updates u = live;
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (ask == null || u == null || !u.visible) return; // the next opening offers it again
            try {
                u.a.startActivity(ask);
            } catch (RuntimeException e) {
                Log.w("Sky", "confirm", e);
                failed(c, code);
            }
        } else if (status == PackageInstaller.STATUS_FAILURE_ABORTED && u != null && !i.getBooleanExtra("allowed", true) && c.getPackageManager().canRequestPackageInstalls()) {
            u.install(); // the first time: the user has just allowed this app to install, and the window closed meanwhile
        } else if (status != PackageInstaller.STATUS_SUCCESS) {
            Log.w("Sky", "install status " + status + " " + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
            failed(c, code);
        }
    }

    /** Declined or impossible: the window does not open by itself again for a day. About still offers it. */
    private static void failed(Context c, int code) {
        c.getSharedPreferences("update", Context.MODE_PRIVATE).edit().putInt("no", code).putLong("noAt", System.currentTimeMillis()).apply();
        Updates u = live;
        if (u != null && !u.closed) u.out.emit("update", "state", "notInstalled", "version", version, "percent", 100, "notes", "{}", "ask", false, "byHand", true);
    }
}
