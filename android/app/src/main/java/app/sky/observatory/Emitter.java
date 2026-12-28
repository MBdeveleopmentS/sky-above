package app.sky.observatory;

import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.webkit.ValueCallback;
import android.webkit.WebView;

/** Delivers events to the page on the UI thread. Pose events keep at most one evaluation in flight. */
final class Emitter {
    private static final long STUCK_MS = 1500;
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile WebView web; // null once the activity is gone

    private final Object lock = new Object();
    private String nextPose;
    private boolean busy;
    private long sentAt;
    private int turn;

    void attach(WebView w) { web = w; }

    void detach() { web = null; }

    void emit(String event, Object... kv) {
        final String js = Pure.script(event, Pure.json(Pure.map(kv)));
        main.post(new Runnable() {
            @Override public void run() { eval(js, null); }
        });
    }

    void pose(String json) {
        String js = Pure.script("pose", json);
        synchronized (lock) {
            nextPose = js;
            long now = SystemClock.uptimeMillis();
            // The callback is lost if the page reloads in between, hence the time limit.
            if (busy && now - sentAt < STUCK_MS) return;
            busy = true;
            sentAt = now;
            turn++;
        }
        main.post(pump);
    }

    private final Runnable pump = new Runnable() {
        @Override public void run() {
            final String js;
            final int mine;
            synchronized (lock) {
                js = nextPose;
                nextPose = null;
                mine = turn;
                if (js == null || web == null) { busy = false; return; }
                sentAt = SystemClock.uptimeMillis();
            }
            eval(js, new ValueCallback<String>() {
                @Override public void onReceiveValue(String v) {
                    synchronized (lock) {
                        if (mine != turn) return;
                        if (nextPose == null) { busy = false; return; }
                        sentAt = SystemClock.uptimeMillis();
                    }
                    main.post(pump);
                }
            });
        }
    };

    /** UI thread only. */
    void eval(String js, ValueCallback<String> cb) {
        WebView w = web;
        if (w == null) return;
        try {
            w.evaluateJavascript(js, cb);
        } catch (Throwable t) { // also OutOfMemoryError on a huge response body
            Log.w("Sky", "event not delivered", t);
        }
    }
}
