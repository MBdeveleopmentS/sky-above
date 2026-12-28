package app.sky.observatory;

import android.app.Activity;
import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.view.Surface;
import java.util.LinkedHashMap;
import java.util.Map;

/** Orientation, light and pressure, exactly as Android reports them. */
final class Sensors implements SensorEventListener {
    private static final long RAW_KEEP_MS = 5000;
    private static final String[] RAW_NAMES = {"mag", "gyro", "accel", "rotation"};
    private static final int[] RAW_TYPES = {
        Sensor.TYPE_MAGNETIC_FIELD, Sensor.TYPE_GYROSCOPE, Sensor.TYPE_ACCELEROMETER, Sensor.TYPE_ROTATION_VECTOR
    };

    private final Activity activity;
    private final Emitter out;
    private final SensorManager sm; // null on odd devices
    private final HandlerThread thread = new HandlerThread("sky-sensors");
    private final Handler h;

    // Everything below is touched only while holding this object's lock.
    private boolean wanted, resumed, listening, rawListening, dead;
    private int hz = 60;
    private long rawUntil, envAt;
    private Float lux, hPa;
    private boolean envDirty;
    private final Map<String, Object> raw = new LinkedHashMap<String, Object>();

    Sensors(Activity a, Emitter out) {
        activity = a;
        this.out = out;
        sm = (SensorManager) a.getSystemService(Context.SENSOR_SERVICE);
        thread.start();
        h = new Handler(thread.getLooper());
    }

    Map<String, Object> available() {
        return Pure.map(
            "rotation", has(Sensor.TYPE_ROTATION_VECTOR), "gyro", has(Sensor.TYPE_GYROSCOPE),
            "mag", has(Sensor.TYPE_MAGNETIC_FIELD), "light", has(Sensor.TYPE_LIGHT),
            "pressure", has(Sensor.TYPE_PRESSURE));
    }

    private boolean has(int type) { return sm != null && sm.getDefaultSensor(type) != null; }

    synchronized void start(int rate) {
        hz = Math.max(1, Math.min(100, rate)); // above 200 Hz Android 12+ demands another permission
        wanted = true;
        unlisten();
        listen();
    }

    synchronized void stop() {
        wanted = false;
        unlisten();
    }

    synchronized void onResume() { resumed = true; listen(); }

    synchronized void onPause() { resumed = false; unlisten(); unlistenRaw(); }

    synchronized void destroy() {
        dead = true;
        unlisten();
        unlistenRaw();
        thread.quitSafely();
    }

    private void listen() {
        if (!wanted || !resumed || listening || dead || sm == null) return;
        listening = true;
        add(Sensor.TYPE_ROTATION_VECTOR, 1000000 / hz);
        add(Sensor.TYPE_LIGHT, SensorManager.SENSOR_DELAY_NORMAL);
        add(Sensor.TYPE_PRESSURE, SensorManager.SENSOR_DELAY_NORMAL);
    }

    private void add(int type, int periodUs) {
        Sensor s = sm.getDefaultSensor(type);
        if (s == null) return;
        try { sm.registerListener(this, s, periodUs, h); } catch (RuntimeException ignored) { /* stays silent: no reading */ }
    }

    private void unlisten() {
        if (listening && sm != null) sm.unregisterListener(this);
        listening = false;
        lux = null;
        hPa = null;
        envDirty = false;
    }

    @Override public void onAccuracyChanged(Sensor sensor, int accuracy) {}

    @Override public void onSensorChanged(SensorEvent e) {
        int type = e.sensor.getType();
        if (type == Sensor.TYPE_ROTATION_VECTOR) {
            float[] q = new float[4];
            quaternion(e.values, q);
            float err = e.values.length > 4 ? e.values[4] : -1;
            int acc = Math.max(0, Math.min(3, e.accuracy));
            out.pose(Pure.json(Pure.map(
                "q", q, "acc", acc, "err", err < 0 || Float.isNaN(err) ? -1 : (float) Math.toDegrees(err), "rot", displayRotation())));
            return;
        }
        Map<String, Object> env = null;
        synchronized (this) {
            if (!listening || e.values.length == 0) return;
            if (type == Sensor.TYPE_LIGHT) lux = e.values[0];
            else if (type == Sensor.TYPE_PRESSURE) hPa = e.values[0];
            envDirty = true;
            long now = SystemClock.elapsedRealtime();
            if (envDirty && now - envAt >= 500) {
                envAt = now;
                envDirty = false;
                env = new LinkedHashMap<String, Object>();
                if (lux != null) env.put("lux", lux);
                if (hPa != null) env.put("hPa", hPa);
            }
        }
        if (env != null) {
            Object[] kv = new Object[env.size() * 2];
            int i = 0;
            for (Map.Entry<String, Object> x : env.entrySet()) { kv[i++] = x.getKey(); kv[i++] = x.getValue(); }
            out.emit("env", kv);
        }
    }

    /** Android's x, y, z, w. Old drivers leave w out; then it follows from unit length. */
    private static void quaternion(float[] v, float[] q) {
        q[0] = v[0];
        q[1] = v[1];
        q[2] = v[2];
        q[3] = v.length > 3 ? v[3] : (float) Math.sqrt(Math.max(0, 1 - v[0] * v[0] - v[1] * v[1] - v[2] * v[2]));
    }

    @SuppressWarnings("deprecation")
    private int displayRotation() {
        switch (activity.getWindowManager().getDefaultDisplay().getRotation()) {
            case Surface.ROTATION_90: return 90;
            case Surface.ROTATION_180: return 180;
            case Surface.ROTATION_270: return 270;
            default: return 0;
        }
    }

    // ---- raw values for the diagnostics screen; the sensors run only while someone keeps asking ----

    synchronized String raw() {
        rawUntil = SystemClock.elapsedRealtime() + RAW_KEEP_MS;
        if (!rawListening && resumed && !dead && sm != null) {
            rawListening = true;
            raw.clear();
            for (int type : RAW_TYPES) {
                Sensor s = sm.getDefaultSensor(type);
                if (s == null) continue;
                try { sm.registerListener(rawListener, s, SensorManager.SENSOR_DELAY_UI, h); } catch (RuntimeException ignored) { /* reported as null */ }
            }
            h.postDelayed(rawTimeout, RAW_KEEP_MS);
        }
        Map<String, Object> r = Pure.map("now", System.currentTimeMillis(), "running", rawListening);
        for (int i = 0; i < RAW_NAMES.length; i++) {
            r.put(RAW_NAMES[i], has(RAW_TYPES[i]) ? raw.get(RAW_NAMES[i]) : null);
        }
        return Pure.json(r);
    }

    private void unlistenRaw() {
        if (rawListening && sm != null) sm.unregisterListener(rawListener);
        rawListening = false;
        h.removeCallbacks(rawTimeout);
    }

    private final Runnable rawTimeout = new Runnable() {
        @Override public void run() {
            synchronized (Sensors.this) {
                if (!rawListening) return;
                long left = rawUntil - SystemClock.elapsedRealtime();
                if (left > 0) h.postDelayed(this, left);
                else unlistenRaw();
            }
        }
    };

    private final SensorEventListener rawListener = new SensorEventListener() {
        @Override public void onAccuracyChanged(Sensor s, int accuracy) {}

        @Override public void onSensorChanged(SensorEvent e) {
            for (int i = 0; i < RAW_TYPES.length; i++) {
                if (RAW_TYPES[i] != e.sensor.getType()) continue;
                long time = System.currentTimeMillis() - (SystemClock.elapsedRealtimeNanos() - e.timestamp) / 1000000L;
                Map<String, Object> m = Pure.map("v", e.values.clone(), "acc", e.accuracy, "ns", e.timestamp, "time", time,
                    "sensor", e.sensor.getName(), "vendor", e.sensor.getVendor());
                synchronized (Sensors.this) { raw.put(RAW_NAMES[i], m); }
            }
        }
    };
}
