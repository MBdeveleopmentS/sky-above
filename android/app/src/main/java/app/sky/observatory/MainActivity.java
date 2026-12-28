package app.sky.observatory;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;
import java.util.ArrayDeque;
import java.util.Map;

/** One full-screen window with the web app in it, and the native parts that the web app calls. */
public final class MainActivity extends Activity {
    private static final int ASK = 40;
    private static final long BACK_MS = 1200, LINK_TRIES = 60;
    private static long rendererDiedAt = -60000;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Emitter out = new Emitter();
    private FrameLayout root;
    private WebView web;
    private PageChrome chrome;
    private boolean dead;

    Bridge bridge;
    Sensors sensors;
    Locator locator;
    CaptureEngine camera;
    Net net;
    Speech speech;
    Updates updates;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        edgeToEdge();
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.TRANSPARENT);
        setContentView(root);
        root.setOnApplyWindowInsetsListener(insetsListener);

        sensors = new Sensors(this, out);
        locator = new Locator(this, out);
        camera = new CaptureEngine(this, out);
        net = new Net(getApplicationContext(), out);
        speech = new Speech(getApplicationContext(), out);
        updates = new Updates(this, out);
        bridge = new Bridge(this, out);

        try {
            web = new WebView(this);
        } catch (RuntimeException e) { // WebView disabled or in the middle of an update
            Log.e("Sky", "no WebView", e);
            noWebView();
            return;
        }
        setUp(web);
        if (Build.VERSION.SDK_INT >= 33) {
            gate = new BackGate(this);
            gate.set(true);
        }
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        out.attach(web);
        if (state == null && (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0) takeLink(getIntent());
        web.loadUrl(Pure.ORIGIN + "/");
        new Thread("sky-alerts") { // force-stop clears alarms, so arm them again at every start
            @Override public void run() { Alerts.run(getApplicationContext()); RainWatch.rearm(getApplicationContext()); }
        }.start();
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void setUp(WebView w) {
        w.setBackgroundColor(Color.TRANSPARENT); // the splash behind shows until the page paints
        w.setOverScrollMode(View.OVER_SCROLL_NEVER);
        w.setVerticalScrollBarEnabled(false);
        w.setHorizontalScrollBarEnabled(false);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportMultipleWindows(false);
        s.setSupportZoom(false);
        s.setUseWideViewPort(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(w, false);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        try { // a service worker would bypass shouldInterceptRequest and reach the real sky.app; API 24
            Class<?> k = Class.forName("android.webkit.ServiceWorkerController");
            Object c = k.getMethod("getInstance").invoke(null);
            Object set = k.getMethod("getServiceWorkerWebSettings").invoke(c);
            Class.forName("android.webkit.ServiceWorkerWebSettings").getMethod("setBlockNetworkLoads", boolean.class).invoke(set, true);
        } catch (Exception e) {
            Log.w("Sky", "service workers", e);
        }
        chrome = new PageChrome(this);
        w.setWebViewClient(new PageClient(this));
        w.setWebChromeClient(chrome);
        w.addJavascriptInterface(bridge, "Native");
    }

    private void noWebView() {
        TextView t = new TextView(this);
        t.setText(Msg.get(this, R.string.no_webview));
        t.setTextColor(Color.WHITE);
        t.setBackgroundColor(Color.BLACK);
        t.setTextSize(17);
        t.setGravity(Gravity.CENTER);
        int pad = Math.round(32 * getResources().getDisplayMetrics().density);
        t.setPadding(pad, pad, pad, pad);
        root.addView(t);
    }

    // ---- window ----

    private void edgeToEdge() {
        if (Build.VERSION.SDK_INT >= 28) {
            try {
                WindowManager.LayoutParams p = getWindow().getAttributes();
                WindowManager.LayoutParams.class.getField("layoutInDisplayCutoutMode").setInt(p, Build.VERSION.SDK_INT >= 30 ? 3 /* always */ : 1 /* short edges */);
                getWindow().setAttributes(p);
            } catch (Exception e) {
                Log.w("Sky", "cutout mode", e);
            }
        }
        if (Build.VERSION.SDK_INT >= 29) getWindow().setNavigationBarContrastEnforced(false); // the page paints behind the buttons itself
        bars();
    }

    /** The page draws to the edges, but the clock and the phone's own buttons stay in sight and in reach. */
    @SuppressWarnings("deprecation")
    private void bars() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    private volatile int[] edge = {0, 0, 0, 0}; // top, bottom, left, right in CSS pixels

    Map<String, Object> insets() {
        int[] e = edge;
        return Pure.map("top", e[0], "bottom", e[1], "left", e[2], "right", e[3]);
    }

    private final View.OnApplyWindowInsetsListener insetsListener = new View.OnApplyWindowInsetsListener() {
        @SuppressWarnings("deprecation")
        @Override public WindowInsets onApplyWindowInsets(View v, WindowInsets in) {
            float d = getResources().getDisplayMetrics().density;
            int bottom = in.getSystemWindowInsetBottom();
            boolean keyboard = bottom - in.getStableInsetBottom() > 80 * d;
            int[] px = {in.getSystemWindowInsetTop(), keyboard ? 0 : bottom, in.getSystemWindowInsetLeft(), in.getSystemWindowInsetRight()};
            if (Build.VERSION.SDK_INT >= 28) {
                try {
                    Object cut = WindowInsets.class.getMethod("getDisplayCutout").invoke(in);
                    if (cut != null) {
                        String[] side = {"Top", "Bottom", "Left", "Right"};
                        for (int i = 0; i < 4; i++) {
                            if (i == 1 && keyboard) continue;
                            px[i] = Math.max(px[i], (Integer) cut.getClass().getMethod("getSafeInset" + side[i]).invoke(cut));
                        }
                    }
                } catch (Exception ignored) { /* the system bar insets are still right */ }
            }
            int[] css = new int[4];
            for (int i = 0; i < 4; i++) css[i] = (int) Math.ceil(px[i] / d);
            if (!java.util.Arrays.equals(css, edge)) {
                edge = css;
                out.emit("insets", "top", css[0], "bottom", css[1], "left", css[2], "right", css[3]);
            }
            v.setPadding(0, 0, 0, keyboard ? bottom : 0); // the page shrinks above the keyboard
            return keyboard ? in.consumeSystemWindowInsets() : in;
        }
    };

    /** While the sky follows the phone the screen must not flip, above all when it points at the zenith. */
    void lockRotation(final boolean on) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                if (!dead) setRequestedOrientation(on ? ActivityInfo.SCREEN_ORIENTATION_LOCKED : ActivityInfo.SCREEN_ORIENTATION_USER);
            }
        });
    }

    void brightness(double v) {
        WindowManager.LayoutParams p = getWindow().getAttributes();
        p.screenBrightness = v < 0 || Double.isNaN(v) ? WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE : (float) Math.max(0.01, Math.min(1, v));
        getWindow().setAttributes(p);
    }

    private boolean pageKeepsOn, captureKeepsOn; // UI thread

    void keepOn(boolean on) {
        pageKeepsOn = on;
        applyKeepOn();
    }

    void captureKeepsScreenOn(final boolean on) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                captureKeepsOn = on;
                applyKeepOn();
            }
        });
    }

    private void applyKeepOn() {
        if (pageKeepsOn || captureKeepsOn) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    // ---- permissions: one dialog at a time, asked only when a feature is used ----

    private static final class Ask {
        final String[] perms;
        final Runnable then;
        Ask(String[] p, Runnable r) { perms = p; then = r; }
    }

    private final ArrayDeque<Ask> asks = new ArrayDeque<Ask>();
    private boolean asking;

    boolean has(String permission) { return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED; }

    /** Runs "then" on the UI thread once the user has answered, whatever the answer; the caller checks with has(). */
    void withPermissions(final String[] perms, final Runnable then) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                if (dead) return;
                if (granted(perms)) { then.run(); return; }
                asks.add(new Ask(perms, then));
                nextAsk();
            }
        });
    }

    private boolean granted(String[] perms) {
        for (String p : perms) if (!has(p)) return false;
        return true;
    }

    private void nextAsk() {
        while (!asking && !asks.isEmpty()) {
            Ask a = asks.peek();
            if (granted(a.perms)) { // answered by the dialog before it
                asks.remove();
                a.then.run();
                continue;
            }
            asking = true;
            requestPermissions(a.perms, ASK);
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code != ASK) return;
        asking = false;
        Ask a = asks.poll(); // null when the activity was recreated under the dialog
        if (a != null) a.then.run();
        nextAsk();
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == PageChrome.PICK && chrome != null) chrome.picked(result == RESULT_OK ? data : null);
    }

    // ---- links ----

    private String link;
    private long linkTries;

    private void takeLink(Intent i) {
        Uri u = i == null ? null : i.getData();
        String s = u == null ? null : Pure.safeLink(u.toString());
        if (s == null) return;
        link = s;
        linkTries = 0;
    }

    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        setIntent(i);
        takeLink(i);
        deliverLink.run();
    }

    void pageReady() {
        if (web != null) web.setBackgroundColor(Color.BLACK);
        getWindow().setBackgroundDrawable(new ColorDrawable(Color.BLACK));
        deliverLink.run();
    }

    /** The page may still be loading its catalogues, so keep trying until its handler exists. */
    private final Runnable deliverLink = new Runnable() {
        @Override public void run() {
            main.removeCallbacks(this);
            final String l = link;
            if (l == null || dead) return;
            String js = "typeof window.__native==='function'?(window.__native('link'," + Pure.json(Pure.map("url", l)) + "),1):0";
            out.eval(js, new ValueCallback<String>() {
                @Override public void onReceiveValue(String v) {
                    if ("1".equals(v)) {
                        if (l.equals(link)) link = null;
                    } else if (++linkTries < LINK_TRIES) {
                        main.postDelayed(deliverLink, 500);
                    }
                }
            });
        }
    };

    void openOutside(Uri u) {
        String scheme = u.getScheme();
        if ("skyabove".equals(scheme)) {
            takeLink(new Intent(Intent.ACTION_VIEW, u));
            deliverLink.run();
            return;
        }
        if (!"https".equals(scheme) && !"http".equals(scheme) && !"mailto".equals(scheme) && !"geo".equals(scheme)) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, Msg.get(this, R.string.no_app), Toast.LENGTH_LONG).show();
        }
    }

    // ---- back ----

    private boolean backPending;
    private final Runnable leave = new Runnable() {
        @Override public void run() {
            backPending = false;
            if (!dead) moveTaskToBack(true);
        }
    };

    private BackGate gate; // Android 13 and up; older versions call onBackPressed

    void atRoot(boolean yes) {
        if (gate != null && !dead) gate.set(!yes);
    }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() { back(); }

    void back() {
        if (web == null) { finish(); return; }
        if (backPending) return;
        backPending = true;
        main.postDelayed(leave, BACK_MS); // a page that hangs must not trap the user
        out.eval("(window.__back&&window.__back())===true", new ValueCallback<String>() {
            @Override public void onReceiveValue(String v) {
                if (!backPending) return;
                main.removeCallbacks(leave);
                backPending = false;
                if (!"true".equals(v)) leave.run();
            }
        });
    }

    // ---- lifecycle ----

    @Override protected void onStart() {
        super.onStart();
        if (web != null) web.onResume();
        updates.onStart();
        Widgets.follow(this);
    }

    @Override protected void onResume() {
        super.onResume();
        sensors.onResume();
    }

    @Override protected void onPause() {
        sensors.onPause();
        super.onPause();
    }

    /** Not onPause: a permission dialog also pauses the activity, and must not end what it was asked for. */
    @Override protected void onStop() {
        camera.background();
        locator.onStop();
        speech.stop();
        if (web != null) web.onPause();
        updates.onStop();
        Widgets.follow(this);
        super.onStop();
    }

    @Override public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        // UI_HIDDEN (20) and BACKGROUND (40) come every time the app leaves the screen; they are not a shortage.
        if (level == TRIM_MEMORY_RUNNING_LOW || level == TRIM_MEMORY_RUNNING_CRITICAL || level >= TRIM_MEMORY_MODERATE) out.emit("trim", "level", level);
    }

    void rendererGone() {
        long now = SystemClock.elapsedRealtime();
        boolean again = now - rendererDiedAt < 15000;
        rendererDiedAt = now;
        dropWeb();
        if (again) finish(); else recreate();
    }

    private void dropWeb() {
        out.detach();
        if (gate != null) gate.set(false);
        WebView w = web;
        web = null;
        if (w == null) return;
        root.removeView(w);
        w.removeJavascriptInterface("Native");
        w.destroy();
    }

    @Override protected void onDestroy() {
        dead = true;
        main.removeCallbacksAndMessages(null);
        sensors.destroy();
        locator.stop();
        camera.destroy();
        net.destroy();
        speech.destroy();
        bridge.destroy();
        updates.destroy();
        if (chrome != null) chrome.picked(null);
        dropWeb();
        super.onDestroy();
    }
}
