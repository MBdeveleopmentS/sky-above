package app.sky.observatory;

import android.Manifest;
import android.content.Context;
import android.graphics.ImageFormat;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CameraMetadata;
import android.hardware.camera2.CaptureFailure;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.CaptureResult;
import android.hardware.camera2.DngCreator;
import android.hardware.camera2.TotalCaptureResult;
import android.media.ExifInterface;
import android.media.Image;
import android.media.ImageReader;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.util.Log;
import android.util.Range;
import android.util.Rational;
import android.view.Surface;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Still capture through Camera2. Two threads: "h" owns the camera and all state, "io" writes files and
 * closes the image readers, so an image is never released while it is being written.
 *
 * Sequence: delay, open, session, short preview until exposure and focus settle, stills, files, done.
 */
final class CaptureEngine {
    private static final int MAX_FRAMES = 3000, AHEAD = 2, OPEN_TRIES = 6;
    private static final long SETTLE_MS = 4000, SILENCE_MS = 20000, MIN_FREE = 150L << 20;

    private final MainActivity activity;
    private final Context ctx;
    private final Emitter out;
    private final HandlerThread thread = new HandlerThread("sky-camera"), ioThread = new HandlerThread("sky-photo-files");
    private final Handler h, io;
    private Job job; // camera thread only

    private static final class Shot {
        int index;
        Image jpeg, raw;
        TotalCaptureResult result;
        long startedWall;
    }

    private static final class Job {
        Object id;
        Cameras.Cam cam;
        int frames, issued, saved, tries, previews;
        Integer iso;
        Long exp;
        boolean raw, afAuto, afSent, ending, shooting, exposing;
        Float focus;       // dioptres to set, null when the lens is left alone
        String focusUsed;
        int ev;
        long interval, firstAt, settleFrom;
        CameraDevice device;
        CameraCaptureSession session;
        ImageReader jpegReader, rawReader, previewReader;
        TotalCaptureResult metered;
        final List<Shot> shots = new ArrayList<Shot>(); // issued, not yet handed to io, in order
        boolean manual() { return iso != null || exp != null; }
    }

    CaptureEngine(MainActivity a, Emitter out) {
        activity = a;
        ctx = a.getApplicationContext();
        this.out = out;
        thread.start();
        ioThread.start();
        h = new Handler(thread.getLooper());
        io = new Handler(ioThread.getLooper());
    }

    // ---- entry points, any thread ----

    void capture(final String json) {
        activity.withPermissions(new String[] {Manifest.permission.CAMERA}, new Runnable() {
            @Override public void run() {
                h.post(new Runnable() {
                    @Override public void run() { begin(json); }
                });
            }
        });
    }

    void cancel() {
        h.post(new Runnable() {
            @Override public void run() { if (job != null) end(job, null, 0); }
        });
    }

    void background() {
        h.post(new Runnable() {
            @Override public void run() { if (job != null) end(job, "background", R.string.cam_background); }
        });
    }

    void destroy() {
        cancel();
        h.postDelayed(new Runnable() {
            @Override public void run() {
                ioThread.quitSafely();
                thread.quitSafely();
            }
        }, 3000);
    }

    // ---- camera thread ----

    private void refuse(Object id, String code, int msg) {
        out.emit("capture", "id", id, "state", "error", "error", code, "message", Msg.get(ctx, msg));
    }

    private void begin(String json) {
        Object id = null;
        final Job j = new Job();
        long delay;
        try {
            JSONObject o = new JSONObject(json);
            id = j.id = o.isNull("id") ? null : o.get("id");
            if (job != null) { refuse(id, "busy", R.string.cam_busy); return; }
            if (!activity.has(Manifest.permission.CAMERA)) { refuse(id, "denied", R.string.cam_denied); return; }
            j.cam = Cameras.find(ctx, o.isNull("camera") ? null : o.getString("camera"));
            if (j.cam == null) { refuse(id, "none", R.string.cam_none); return; }
            j.frames = Math.max(1, Math.min(MAX_FRAMES, o.isNull("frames") ? 1 : o.getInt("frames")));
            j.iso = o.isNull("iso") ? null : (Integer) (int) Math.round(o.getDouble("iso"));
            j.exp = o.isNull("expNs") ? null : (Long) Math.round(o.getDouble("expNs"));
            j.raw = o.optBoolean("raw", false);
            j.interval = Math.max(0, o.optLong("intervalMs", 0));
            delay = Math.max(0, Math.min(3600000L, o.optLong("delayMs", 0)));
            if (j.manual() && !j.cam.manual) { refuse(id, "manual", R.string.cam_manual); return; }
            if (j.raw && j.cam.raw == null) { refuse(id, "raw", R.string.cam_raw); return; }
            clampExposure(j);
            ev(j, o.optDouble("ev", 0));
            focus(j, o);
        } catch (JSONException e) {
            refuse(id, "request", R.string.bad_request);
            return;
        } catch (RuntimeException e) {
            refuse(id, "request", R.string.bad_request);
            return;
        }
        if (Files.photos(ctx).getUsableSpace() < MIN_FREE) { refuse(id, "space", R.string.no_space); return; }
        job = j;
        activity.captureKeepsScreenOn(true);
        h.postDelayed(new Runnable() {
            @Override public void run() { if (live(j)) open(j); }
        }, delay);
    }

    private boolean live(Job j) { return j == job && !j.ending; }

    private static void clampExposure(Job j) {
        Range<Integer> iso = j.cam.c.get(CameraCharacteristics.SENSOR_INFO_SENSITIVITY_RANGE);
        Range<Long> exp = j.cam.c.get(CameraCharacteristics.SENSOR_INFO_EXPOSURE_TIME_RANGE);
        if (j.iso != null && iso != null) j.iso = iso.clamp(j.iso);
        if (j.exp != null && exp != null) j.exp = exp.clamp(j.exp);
    }

    private static void ev(Job j, double ev) {
        Range<Integer> r = j.cam.c.get(CameraCharacteristics.CONTROL_AE_COMPENSATION_RANGE);
        Rational step = j.cam.c.get(CameraCharacteristics.CONTROL_AE_COMPENSATION_STEP);
        if (r != null && step != null && step.doubleValue() > 0 && !Double.isNaN(ev)) j.ev = r.clamp((int) Math.round(ev / step.doubleValue()));
    }

    private static void focus(Job j, JSONObject o) throws JSONException {
        int[] modes = j.cam.c.get(CameraCharacteristics.CONTROL_AF_AVAILABLE_MODES);
        Float near = j.cam.c.get(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE);
        Object f = o.isNull("focus") ? "inf" : o.get("focus");
        if (near == null || near <= 0) {
            j.focusUsed = "fixed";
        } else if (!"auto".equals(f) && j.cam.manual && Cameras.has(modes, CameraMetadata.CONTROL_AF_MODE_OFF)) {
            float d = f instanceof Number ? ((Number) f).floatValue() : 0;
            j.focus = Math.max(0, Math.min(near, d));
            j.focusUsed = j.focus == 0 ? "inf" : "manual";
        } else {
            // Also the honest outcome for "inf" on a phone that cannot be told where to focus.
            j.focusUsed = "auto";
            j.afAuto = Cameras.has(modes, CameraMetadata.CONTROL_AF_MODE_AUTO);
        }
    }

    private void open(final Job j) {
        CameraManager cm = (CameraManager) ctx.getSystemService(Context.CAMERA_SERVICE);
        watch(j, SILENCE_MS);
        try {
            cm.openCamera(j.cam.id, new CameraDevice.StateCallback() {
                @Override public void onOpened(CameraDevice d) {
                    if (!live(j)) { d.close(); return; }
                    j.device = d;
                    out.emit("capture", "id", j.id, "state", "opened", "i", 0, "n", j.frames);
                    configure(j);
                }

                @Override public void onDisconnected(CameraDevice d) {
                    d.close();
                    if (live(j)) end(j, "in_use", R.string.cam_in_use);
                }

                @Override public void onError(CameraDevice d, int error) {
                    d.close();
                    if (!live(j)) return;
                    if (j.device == null && (error == ERROR_CAMERA_IN_USE || error == ERROR_MAX_CAMERAS_IN_USE)) retry(j);
                    else if (error == ERROR_CAMERA_DISABLED) end(j, "disabled", R.string.cam_disabled);
                    else end(j, "failed", R.string.cam_failed);
                }
            }, h);
        } catch (CameraAccessException e) {
            int r = e.getReason();
            if (r == CameraAccessException.CAMERA_IN_USE || r == CameraAccessException.MAX_CAMERAS_IN_USE) retry(j);
            else if (r == CameraAccessException.CAMERA_DISABLED) end(j, "disabled", R.string.cam_disabled);
            else end(j, "failed", R.string.cam_failed);
        } catch (SecurityException e) {
            end(j, "denied", R.string.cam_denied);
        } catch (RuntimeException e) {
            Log.w("Sky", "open", e);
            end(j, "failed", R.string.cam_failed);
        }
    }

    /** The page's own live view lets go of the camera a moment after it is told to. */
    private void retry(final Job j) {
        if (++j.tries >= OPEN_TRIES) { end(j, "in_use", R.string.cam_in_use); return; }
        h.postDelayed(new Runnable() {
            @Override public void run() { if (live(j)) open(j); }
        }, 400);
    }

    private void configure(final Job j) {
        try {
            j.jpegReader = ImageReader.newInstance(j.cam.jpeg.getWidth(), j.cam.jpeg.getHeight(), ImageFormat.JPEG, AHEAD + 1);
            j.previewReader = ImageReader.newInstance(j.cam.preview.getWidth(), j.cam.preview.getHeight(), ImageFormat.YUV_420_888, 3);
            List<Surface> outs = new ArrayList<Surface>(Arrays.asList(j.previewReader.getSurface(), j.jpegReader.getSurface()));
            if (j.raw) {
                j.rawReader = ImageReader.newInstance(j.cam.raw.getWidth(), j.cam.raw.getHeight(), ImageFormat.RAW_SENSOR, AHEAD + 1);
                outs.add(j.rawReader.getSurface());
                j.rawReader.setOnImageAvailableListener(new ImageReader.OnImageAvailableListener() {
                    @Override public void onImageAvailable(ImageReader r) { image(j, r, true); }
                }, h);
            }
            j.jpegReader.setOnImageAvailableListener(new ImageReader.OnImageAvailableListener() {
                @Override public void onImageAvailable(ImageReader r) { image(j, r, false); }
            }, h);
            j.previewReader.setOnImageAvailableListener(new ImageReader.OnImageAvailableListener() {
                @Override public void onImageAvailable(ImageReader r) {
                    if (!live(j)) return;
                    try {
                        Image i = r.acquireLatestImage();
                        if (i != null) i.close();
                    } catch (RuntimeException ignored) { /* reader closing */ }
                }
            }, h);
            j.device.createCaptureSession(outs, new CameraCaptureSession.StateCallback() {
                @Override public void onConfigured(CameraCaptureSession s) {
                    if (!live(j)) return; // closing the device closes the session too
                    j.session = s;
                    settle(j);
                }

                @Override public void onConfigureFailed(CameraCaptureSession s) {
                    if (live(j)) end(j, "failed", R.string.cam_failed);
                }
            }, h);
        } catch (Exception e) {
            broken(j, e);
        }
    }

    private void broken(Job j, Exception e) {
        Log.w("Sky", "camera", e);
        if (live(j)) end(j, "failed", R.string.cam_failed);
    }

    private <T> void set(CaptureRequest.Builder b, CaptureRequest.Key<T> k, T v) {
        try { b.set(k, v); } catch (RuntimeException ignored) { /* the camera does not know this setting */ }
    }

    private void base(Job j, CaptureRequest.Builder b) {
        set(b, CaptureRequest.CONTROL_MODE, CameraMetadata.CONTROL_MODE_AUTO);
        set(b, CaptureRequest.CONTROL_AE_MODE, CameraMetadata.CONTROL_AE_MODE_ON);
        set(b, CaptureRequest.FLASH_MODE, CameraMetadata.FLASH_MODE_OFF);
        set(b, CaptureRequest.CONTROL_AE_EXPOSURE_COMPENSATION, j.ev);
        Range<Integer>[] fps = j.cam.c.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES);
        Range<Integer> slow = null; // the slowest floor lets automatic exposure stay open longest
        if (fps != null) for (Range<Integer> r : fps) {
            if (slow == null || r.getLower() < slow.getLower() || r.getLower().equals(slow.getLower()) && r.getUpper() > slow.getUpper()) slow = r;
        }
        if (slow != null) set(b, CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, slow);
        if (j.focus != null) {
            set(b, CaptureRequest.CONTROL_AF_MODE, CameraMetadata.CONTROL_AF_MODE_OFF);
            set(b, CaptureRequest.LENS_FOCUS_DISTANCE, j.focus);
        } else if (j.afAuto) {
            set(b, CaptureRequest.CONTROL_AF_MODE, CameraMetadata.CONTROL_AF_MODE_AUTO);
        }
    }

    /** A few preview frames so that the lens has arrived and automatic exposure has converged. */
    private void settle(final Job j) {
        watch(j, SETTLE_MS + 8000);
        j.settleFrom = SystemClock.elapsedRealtime();
        try {
            final CaptureRequest.Builder b = j.device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
            b.addTarget(j.previewReader.getSurface());
            base(j, b);
            j.session.setRepeatingRequest(b.build(), new CameraCaptureSession.CaptureCallback() {
                @Override public void onCaptureCompleted(CameraCaptureSession s, CaptureRequest q, TotalCaptureResult r) {
                    if (!live(j)) return;
                    j.metered = r;
                    j.previews++;
                    if (j.shooting) return;
                    try {
                        if (j.afAuto && !j.afSent && j.previews >= 3) {
                            j.afSent = true;
                            b.set(CaptureRequest.CONTROL_AF_TRIGGER, CameraMetadata.CONTROL_AF_TRIGGER_START);
                            s.capture(b.build(), null, h);
                            b.set(CaptureRequest.CONTROL_AF_TRIGGER, CameraMetadata.CONTROL_AF_TRIGGER_IDLE);
                            return;
                        }
                        boolean late = SystemClock.elapsedRealtime() - j.settleFrom > SETTLE_MS;
                        if (late || j.previews >= 6 && settled(j, r)) shoot(j);
                    } catch (Exception e) {
                        broken(j, e);
                    }
                }
            }, h);
        } catch (Exception e) {
            broken(j, e);
        }
    }

    private static boolean settled(Job j, CaptureResult r) {
        if (j.iso == null || j.exp == null) {
            Integer ae = r.get(CaptureResult.CONTROL_AE_STATE);
            if (ae != null && ae != CameraMetadata.CONTROL_AE_STATE_CONVERGED && ae != CameraMetadata.CONTROL_AE_STATE_LOCKED
                && ae != CameraMetadata.CONTROL_AE_STATE_FLASH_REQUIRED) return false;
        }
        if (j.afAuto) {
            Integer af = r.get(CaptureResult.CONTROL_AF_STATE);
            return af != null && (af == CameraMetadata.CONTROL_AF_STATE_FOCUSED_LOCKED || af == CameraMetadata.CONTROL_AF_STATE_NOT_FOCUSED_LOCKED);
        }
        Integer lens = r.get(CaptureResult.LENS_STATE);
        return lens == null || lens == CameraMetadata.LENS_STATE_STATIONARY;
    }

    private void shoot(Job j) throws CameraAccessException {
        j.shooting = true;
        if (j.manual()) {
            if (j.iso == null || j.exp == null) { // one value given: the other follows from the light meter
                Integer s = j.metered.get(CaptureResult.SENSOR_SENSITIVITY);
                Long t = j.metered.get(CaptureResult.SENSOR_EXPOSURE_TIME);
                if (s == null || t == null) { end(j, "manual", R.string.cam_manual); return; }
                double light = (double) s * t;
                if (j.iso == null) j.iso = (int) Math.max(1, Math.min(1e7, light / j.exp));
                else j.exp = (long) (light / j.iso);
                clampExposure(j);
            }
            j.session.stopRepeating();
        }
        j.firstAt = SystemClock.elapsedRealtime();
        pump(j);
    }

    /** Issues stills when their time has come, at most AHEAD unsaved at once so that memory stays bounded. */
    private void pump(final Job j) {
        if (!live(j)) return;
        try {
            while (j.issued < j.frames && j.issued - j.saved < AHEAD) {
                if (j.interval > 0) {
                    if (j.exposing) return; // the finished exposure calls again
                    long wait = j.firstAt + j.issued * j.interval - SystemClock.elapsedRealtime();
                    if (wait > 0) {
                        h.removeCallbacksAndMessages(j);
                        h.postAtTime(new Runnable() {
                            @Override public void run() { pump(j); }
                        }, j, SystemClock.uptimeMillis() + wait);
                        if (j.issued == j.saved) h.removeCallbacks(silence);
                        return;
                    }
                }
                still(j);
            }
        } catch (Exception e) {
            broken(j, e);
        }
    }

    private void still(final Job j) throws CameraAccessException {
        CaptureRequest.Builder b = j.device.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE);
        b.addTarget(j.jpegReader.getSurface());
        if (j.raw) b.addTarget(j.rawReader.getSurface());
        base(j, b);
        set(b, CaptureRequest.JPEG_QUALITY, (byte) 97);
        set(b, CaptureRequest.JPEG_ORIENTATION, j.cam.orientation); // upright for the phone held in its natural position
        if (j.raw) set(b, CaptureRequest.STATISTICS_LENS_SHADING_MAP_MODE, CameraMetadata.STATISTICS_LENS_SHADING_MAP_MODE_ON);
        if (j.manual()) {
            set(b, CaptureRequest.CONTROL_AE_MODE, CameraMetadata.CONTROL_AE_MODE_OFF);
            set(b, CaptureRequest.SENSOR_SENSITIVITY, j.iso);
            set(b, CaptureRequest.SENSOR_EXPOSURE_TIME, j.exp);
            set(b, CaptureRequest.SENSOR_FRAME_DURATION, j.exp);
            if (Cameras.has(j.cam.c.get(CameraCharacteristics.CONTROL_AWB_AVAILABLE_MODES), CameraMetadata.CONTROL_AWB_MODE_DAYLIGHT)) {
                set(b, CaptureRequest.CONTROL_AWB_MODE, CameraMetadata.CONTROL_AWB_MODE_DAYLIGHT); // equal colour across a stack
            }
            if (j.exp >= 500000000L && Cameras.has(j.cam.c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_OPTICAL_STABILIZATION),
                CameraMetadata.LENS_OPTICAL_STABILIZATION_MODE_OFF)) {
                set(b, CaptureRequest.LENS_OPTICAL_STABILIZATION_MODE, CameraMetadata.LENS_OPTICAL_STABILIZATION_MODE_OFF); // it drifts on a tripod
            }
        }
        final Shot shot = new Shot();
        shot.index = j.issued;
        j.session.capture(b.build(), new CameraCaptureSession.CaptureCallback() {
            @Override public void onCaptureStarted(CameraCaptureSession s, CaptureRequest q, long timestamp, long frameNumber) {
                shot.startedWall = System.currentTimeMillis();
            }

            @Override public void onCaptureCompleted(CameraCaptureSession s, CaptureRequest q, TotalCaptureResult r) {
                if (!live(j)) return;
                shot.result = r;
                j.exposing = false;
                ready(j);
                pump(j);
            }

            @Override public void onCaptureFailed(CameraCaptureSession s, CaptureRequest q, CaptureFailure f) {
                if (live(j)) end(j, "failed", R.string.cam_failed);
            }
        }, h);
        j.shots.add(shot);
        j.issued++;
        j.exposing = true;
        watch(j, SILENCE_MS + (j.exp == null ? 0 : 4 * j.exp / 1000000L));
    }

    /** Images arrive in the order the stills were issued; a failed still ends the job, so order is enough. */
    private void image(Job j, ImageReader r, boolean raw) {
        if (!live(j)) return; // closed together with its reader
        Image i;
        try {
            i = r.acquireNextImage();
        } catch (RuntimeException e) {
            broken(j, e);
            return;
        }
        if (i == null) return;
        for (Shot s : j.shots) {
            if (raw ? s.raw != null : s.jpeg != null) continue;
            if (raw) s.raw = i; else s.jpeg = i;
            ready(j);
            return;
        }
        i.close();
    }

    private void ready(final Job j) {
        while (!j.shots.isEmpty()) {
            final Shot s = j.shots.get(0);
            if (s.result == null || s.jpeg == null || j.raw && s.raw == null) return;
            j.shots.remove(0);
            io.post(new Runnable() {
                @Override public void run() { save(j, s); }
            });
        }
    }

    // ---- file thread ----

    private void save(final Job j, Shot s) {
        final Long iso = asLong(s.result.get(CaptureResult.SENSOR_SENSITIVITY)), exp = s.result.get(CaptureResult.SENSOR_EXPOSURE_TIME);
        final long time = wallClock(j, s, exp);
        SimpleDateFormat f = new SimpleDateFormat("yyyyMMdd_HHmmss_SSS", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        String name = "SKY_" + f.format(new Date(time)) + "Z_" + (s.index + 1);
        File dir = Files.photos(ctx), jpg = new File(dir, name + ".jpg"), dng = new File(dir, name + ".dng");
        final Object[] event;
        boolean ok = false;
        try {
            boolean turned = j.cam.orientation % 180 != 0;
            int w = s.jpeg.getWidth(), h0 = s.jpeg.getHeight();
            ByteBuffer data = s.jpeg.getPlanes()[0].getBuffer();
            FileOutputStream o = new FileOutputStream(jpg);
            try {
                while (data.hasRemaining()) o.getChannel().write(data);
            } finally {
                o.close();
            }
            if (j.raw) {
                DngCreator d = new DngCreator(j.cam.c, s.result);
                FileOutputStream r = new FileOutputStream(dng);
                try {
                    d.setOrientation(exif(j.cam.orientation));
                    d.writeImage(r, s.raw);
                } finally {
                    r.close();
                    d.close();
                }
            }
            event = new Object[] {"id", j.id, "state", "frame", "i", s.index + 1, "n", j.frames,
                "url", Pure.ORIGIN + "/files/" + jpg.getName(), "dng", j.raw ? Pure.ORIGIN + "/files/" + dng.getName() : null,
                "iso", iso, "expNs", exp, "focal", s.result.get(CaptureResult.LENS_FOCAL_LENGTH),
                "w", turned ? h0 : w, "h", turned ? w : h0, "time", time, "rotation", j.cam.orientation,
                "focus", j.focusUsed, "focusD", s.result.get(CaptureResult.LENS_FOCUS_DISTANCE)};
            ok = true;
        } catch (IOException e) {
            saveFailed(j, e);
            return;
        } catch (RuntimeException e) {
            saveFailed(j, e);
            return;
        } finally {
            if (!ok) { jpg.delete(); dng.delete(); }
            s.jpeg.close();
            if (s.raw != null) s.raw.close();
        }
        h.post(new Runnable() {
            @Override public void run() {
                if (j != job) return;
                j.saved++;
                out.emit("capture", event);
                if (j.ending) return;
                if (j.saved == j.frames) end(j, null, 0);
                else if (Files.photos(ctx).getUsableSpace() < MIN_FREE) end(j, "space", R.string.no_space);
                else pump(j);
            }
        });
    }

    private void saveFailed(final Job j, Exception e) {
        Log.w("Sky", "photo not saved", e);
        h.post(new Runnable() {
            @Override public void run() { if (live(j)) end(j, "save", R.string.cam_save); }
        });
    }

    private static Long asLong(Integer i) { return i == null ? null : (Long) (long) i; }

    /** Start of the exposure on the wall clock, from the sensor's own timestamp when that is believable. */
    private static long wallClock(Job j, Shot s, Long exp) {
        Long ts = s.result.get(CaptureResult.SENSOR_TIMESTAMP);
        Integer source = j.cam.c.get(CameraCharacteristics.SENSOR_INFO_TIMESTAMP_SOURCE);
        long now = System.currentTimeMillis();
        if (ts != null) {
            boolean real = source != null && source == CameraMetadata.SENSOR_INFO_TIMESTAMP_SOURCE_REALTIME;
            long age = ((real ? SystemClock.elapsedRealtimeNanos() : System.nanoTime()) - ts) / 1000000L;
            if (age >= 0 && age < 60000 + (exp == null ? 0 : 4 * exp / 1000000L)) return now - age;
        }
        return s.startedWall > 0 ? s.startedWall : now;
    }

    private static int exif(int degrees) {
        switch (degrees) {
            case 90: return ExifInterface.ORIENTATION_ROTATE_90;
            case 180: return ExifInterface.ORIENTATION_ROTATE_180;
            case 270: return ExifInterface.ORIENTATION_ROTATE_270;
            default: return ExifInterface.ORIENTATION_NORMAL;
        }
    }

    // ---- ending ----

    private final Runnable silence = new Runnable() {
        @Override public void run() { if (job != null) end(job, "timeout", R.string.cam_timeout); }
    };

    private void watch(Job j, long ms) {
        h.removeCallbacks(silence);
        h.postDelayed(silence, ms);
    }

    /** code null means finished or cancelled. Frames already on their way to disk are still reported first. */
    private void end(final Job j, final String code, final int msg) {
        if (j.ending || j != job) return;
        j.ending = true;
        h.removeCallbacks(silence);
        h.removeCallbacksAndMessages(j);
        try { if (j.session != null) j.session.abortCaptures(); } catch (Exception ignored) { /* already closed */ }
        try { if (j.session != null) j.session.close(); } catch (RuntimeException ignored) { /* already closed */ }
        try { if (j.device != null) j.device.close(); } catch (RuntimeException ignored) { /* already closed */ }
        activity.captureKeepsScreenOn(false);
        io.post(new Runnable() {
            @Override public void run() {
                for (ImageReader r : new ImageReader[] {j.jpegReader, j.rawReader, j.previewReader}) {
                    if (r != null) try { r.close(); } catch (RuntimeException ignored) { /* already closed */ }
                }
                h.post(new Runnable() {
                    @Override public void run() {
                        job = null;
                        if (code == null) out.emit("capture", "id", j.id, "state", "done", "i", j.saved, "n", j.frames, "cancelled", j.saved < j.frames);
                        else out.emit("capture", "id", j.id, "state", "error", "i", j.saved, "n", j.frames, "error", code, "message", Msg.get(ctx, msg));
                    }
                });
            }
        });
    }
}
