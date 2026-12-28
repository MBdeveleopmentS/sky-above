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
 * Keeps the GitHub version up to date. Every opening looks for a new version and downloads it at once, and then Android's own
 * installation window opens. Someone who says no is asked again a day later. Android itself refuses a package that is not signed
 * with this app's key.
 */
final class Updates {
    private static final long AGAIN_MS = 30 * 60000L, NO_MS = 24 * 3600000L;
    private static volatile Updates live;

    private final MainActivity a;
    private final Emitter out;
    private final Context ctx;
    private final SharedPreferences prefs;
    private final File dir;
    private final ExecutorService work = Executors.newSingleThreadExecutor();
    private volatile String state = "idle", version = "", notes = "{}";
    private volatile int code, percent;
    private volatile boolean closed, visible, byHand, again;
    private long checkedAt = -AGAIN_MS;

    Updates(MainActivity a, Emitter out) {
        this.a = a;
        this.out = out;
        ctx = a.getApplicationContext();
        prefs = ctx.getSharedPreferences("update", Context.MODE_PRIVATE);
        dir = new File(ctx.getCacheDir(), "update");
        live = this;
    }

    // ---- called by the app ----

    void onStart() {
        visible = true;
        if (again) { again = false; install(); }
        if (prefs.getBoolean("auto", true) && android.os.SystemClock.elapsedRealtime() - checkedAt >= AGAIN_MS) check(false);
    }

    void onStop() { visible = false; }

    void destroy() {
        closed = true;
        if (live == this) live = null;
        work.shutdown();
    }

    void config(boolean auto, boolean wifi) {
        prefs.edit().putBoolean("auto", auto).putBoolean("wifi", wifi).apply();
        if (auto && !"ready".equals(state)) check(false);
    }

    String state() {
        return Pure.json(Pure.map("on", true, "repo", Channel.REPO, "auto", prefs.getBoolean("auto", true), "wifi", prefs.getBoolean("wifi", false), "state", state, "version", version,
            "code", code, "percent", percent, "notes", notes, "ask", ask()));
    }

    /** Whether the installation window may open by itself: not within a day of a "no" to the same version. */
    private boolean ask() {
        long since = System.currentTimeMillis() - prefs.getLong("noAt", 0);
        return "ready".equals(state) && !(prefs.getInt("no", 0) == code && since >= 0 && since < NO_MS);
    }

    void check(final boolean byUser) {
        if ("downloading".equals(state) || "checking".equals(state)) return;
        checkedAt = android.os.SystemClock.elapsedRealtime();
        run(new Runnable() { @Override public void run() { look(byUser); } });
    }

    void install() { run(new Runnable() { @Override public void run() { commit(); } }); }

    private void run(Runnable r) {
        try { work.execute(r); } catch (RejectedExecutionException ignored) { /* closing */ }
    }

    private void set(String s) {
        state = s;
        if (!closed) out.emit("update", "state", s, "version", version, "percent", percent, "notes", notes, "ask", ask(), "byHand", byHand);
    }

    // ---- look and download ----

    private void look(boolean byUser) {
        byHand = byUser;
        set("checking");
        try {
            int mine = own().versionCode;
            JSONObject j = new JSONObject(Fetch.text(Channel.LIST));
            int c = j.getInt("versionCode");
            String url = j.getString("apk"), sha = j.getString("sha256");
            long size = j.getLong("size");
            if (c <= mine || j.optInt("minSdk", 1) > Build.VERSION.SDK_INT) { clear(null); set("current"); return; }
            if (!Fetch.fromProject(url, Channel.REPO) || !sha.matches("[0-9a-fA-F]{64}") || size < 100000 || size > 300000000L) throw new IOException("bad list");
            code = c;
            version = j.getString("versionName");
            JSONObject n = j.optJSONObject("notes");
            notes = n == null ? "{}" : n.toString();
            File done = new File(dir, c + ".apk"), part = new File(dir, c + ".part");
            clear(String.valueOf(c));
            if (!done.isFile()) {
                if (!byUser && prefs.getBoolean("wifi", false) && metered()) { set("waiting"); return; }
                if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("no folder");
                if (dir.getUsableSpace() < size * 3) throw new IOException("no space");
                percent = 0;
                set("downloading");
                Fetch.file(url, part, size, sha, new Fetch.Progress() {
                    @Override public void at(long d, long all) throws IOException {
                        if (closed) throw new IOException("closing"); // the part stays, and the next opening goes on from it
                        int p = (int) (100 * d / all);
                        if (p >= percent + 5) { percent = p; set("downloading"); }
                    }
                });
                if (!genuine(part, c)) { part.delete(); throw new IOException("not our package"); }
                if (!part.renameTo(done)) throw new IOException("rename");
            }
            set("ready");
        } catch (IOException | JSONException | RuntimeException e) {
            Log.w("Sky", "update: " + e.getMessage());
            set("failed");
        }
    }

    @SuppressWarnings("deprecation")
    private boolean metered() {
        ConnectivityManager m = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
        return m == null || m.isActiveNetworkMetered();
    }

    private PackageInfo own() {
        try {
            return ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), signatures());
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
    private boolean genuine(File f, int c) {
        PackageInfo p = ctx.getPackageManager().getPackageArchiveInfo(f.getPath(), signatures());
        if (p == null || !ctx.getPackageName().equals(p.packageName) || p.versionCode != c) return false;
        Signature[] x = signers(p), y = signers(own());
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
        if (u != null && !u.closed) u.out.emit("update", "state", "notInstalled", "version", u.version, "percent", 100, "notes", "{}", "ask", false, "byHand", true);
    }
}
