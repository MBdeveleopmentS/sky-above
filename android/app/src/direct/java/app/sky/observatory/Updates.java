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
import android.os.Handler;
import android.os.Looper;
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
 * Keeps the GitHub version up to date. Every opening looks for a new version and downloads it at once. On Android 12 and up it is
 * installed when the user leaves the app; when Android wants a confirmation, the page asks for it the next time. Android itself
 * refuses a package that is not signed with this app's key.
 */
final class Updates {
    private static final long AGAIN_MS = 30 * 60000L, SETTLE_MS = 8000;
    private static volatile Updates live;

    private final MainActivity a;
    private final Emitter out;
    private final Context ctx;
    private final SharedPreferences prefs;
    private final File dir;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService work = Executors.newSingleThreadExecutor();
    private volatile String state = "idle", version = "", notes = "{}";
    private volatile int code, percent;
    private volatile boolean closed, visible, byHand, hold;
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
        main.removeCallbacks(quietly);
        if (prefs.getBoolean("auto", true) && android.os.SystemClock.elapsedRealtime() - checkedAt >= AGAIN_MS) check(false);
    }

    /** busy: a file picker or a permission question covers the app, and it is about to come back. */
    void onStop(boolean busy) {
        visible = false;
        if (!busy && !hold && "ready".equals(state) && Build.VERSION.SDK_INT >= 31 && prefs.getBoolean("auto", true) && prefs.getInt("ask", 0) != code) main.postDelayed(quietly, SETTLE_MS);
    }

    /** True while the page holds something unfinished, such as a half-written note. */
    void hold(boolean on) { hold = on; }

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

    private boolean ask() { return "ready".equals(state) && (Build.VERSION.SDK_INT < 31 || prefs.getInt("ask", 0) == code); }

    void check(final boolean byUser) {
        if ("downloading".equals(state) || "checking".equals(state)) return;
        checkedAt = android.os.SystemClock.elapsedRealtime();
        run(new Runnable() { @Override public void run() { look(byUser); } });
    }

    void install() { run(new Runnable() { @Override public void run() { commit(true); } }); }

    private final Runnable quietly = new Runnable() {
        @Override public void run() {
            if (!visible && !closed) Updates.this.run(new Runnable() { @Override public void run() { if (!visible) commit(false); } });
        }
    };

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

    private void commit(boolean byUser) {
        File f = new File(dir, code + ".apk");
        if (!"ready".equals(state) || !f.isFile()) return;
        PackageInstaller pi = ctx.getPackageManager().getPackageInstaller();
        int id = -1;
        try {
            for (PackageInstaller.SessionInfo s : pi.getMySessions()) pi.abandonSession(s.getSessionId());
            PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            p.setAppPackageName(ctx.getPackageName());
            p.setSize(f.length());
            if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(byUser ? PackageInstaller.SessionParams.USER_ACTION_REQUIRED : PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
            id = pi.createSession(p);
            try (PackageInstaller.Session s = pi.openSession(id)) {
                try (InputStream in = new FileInputStream(f); OutputStream to = s.openWrite("sky", 0, f.length())) {
                    byte[] buf = new byte[65536];
                    for (int n; (n = in.read(buf)) >= 0; ) to.write(buf, 0, n);
                    s.fsync(to);
                }
                Intent i = new Intent(ctx, UpdateReceiver.class).putExtra("code", code).putExtra("byUser", byUser);
                if (!byUser && visible) { s.abandon(); return; } // the user came back in the meantime
                s.commit(PendingIntent.getBroadcast(ctx, id, i, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0)).getIntentSender());
            }
        } catch (IOException | RuntimeException e) {
            Log.w("Sky", "install", e);
            if (id >= 0) try { pi.abandonSession(id); } catch (RuntimeException ignored) { /* already gone */ }
            failed(ctx, code, byUser);
        }
    }

    @SuppressWarnings("deprecation")
    static void result(Context c, Intent i) {
        int status = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE), code = i.getIntExtra("code", 0);
        boolean byUser = i.getBooleanExtra("byUser", false);
        Updates u = live;
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (byUser && ask != null && u != null && u.visible) {
                try {
                    u.a.startActivity(ask);
                } catch (RuntimeException e) {
                    Log.w("Sky", "confirm", e);
                    failed(c, code, true);
                }
            } else {
                c.getSharedPreferences("update", Context.MODE_PRIVATE).edit().putInt("ask", code).apply(); // the page asks next time
            }
        } else if (status == PackageInstaller.STATUS_FAILURE_ABORTED) {
            Log.i("Sky", "update not wanted now");
        } else if (status != PackageInstaller.STATUS_SUCCESS) {
            Log.w("Sky", "install status " + status + " " + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
            failed(c, code, byUser);
        }
    }

    /** A quiet try that failed is not repeated: from now on the user is asked. */
    private static void failed(Context c, int code, boolean byUser) {
        c.getSharedPreferences("update", Context.MODE_PRIVATE).edit().putInt("ask", code).apply();
        Updates u = live;
        if (byUser && u != null && !u.closed) u.out.emit("update", "state", "notInstalled", "version", u.version, "percent", 100, "notes", "{}", "ask", true, "byHand", true);
    }
}
