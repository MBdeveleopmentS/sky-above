package app.sky.observatory;

import android.content.Context;
import android.graphics.ImageFormat;
import android.graphics.Rect;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CameraMetadata;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.util.Range;
import android.util.Size;
import android.util.SizeF;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** What each camera can do. Unknown values stay null. */
final class Cameras {
    private Cameras() {}

    static final class Cam {
        String id;
        CameraCharacteristics c;
        Size jpeg, raw, preview;
        boolean manual, front;
        int orientation;
        Map<String, Object> json;
    }

    private static List<Cam> cache;

    /** No permission needed for reading characteristics. A failed read is not cached. */
    static synchronized List<Cam> list(Context ctx) {
        if (cache != null) return cache;
        List<Cam> r = new ArrayList<Cam>();
        CameraManager cm = (CameraManager) ctx.getSystemService(Context.CAMERA_SERVICE);
        if (cm == null) return r;
        boolean complete = true;
        String[] ids;
        try {
            ids = cm.getCameraIdList();
        } catch (Exception e) {
            return r;
        }
        for (String id : ids) {
            try {
                Cam k = read(id, cm.getCameraCharacteristics(id));
                if (k != null) r.add(k);
            } catch (Exception e) {
                complete = false;
            }
        }
        if (complete && !r.isEmpty()) cache = r;
        return r;
    }

    static Cam find(Context ctx, String id) {
        List<Cam> all = list(ctx);
        for (Cam k : all) if (k.id.equals(id)) return k;
        if (id != null) return null;
        for (Cam k : all) if (!k.front) return k;
        return all.isEmpty() ? null : all.get(0);
    }

    static boolean has(int[] a, int v) {
        if (a != null) for (int x : a) if (x == v) return true;
        return false;
    }

    private static Size largest(Size[] a) {
        Size best = null;
        if (a != null) for (Size s : a) {
            if (best == null || (long) s.getWidth() * s.getHeight() > (long) best.getWidth() * best.getHeight()) best = s;
        }
        return best;
    }

    private static Cam read(String id, CameraCharacteristics c) {
        Integer facing = c.get(CameraCharacteristics.LENS_FACING);
        StreamConfigurationMap map = c.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
        int[] caps = c.get(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES);
        if (map == null || facing == null || facing == CameraMetadata.LENS_FACING_EXTERNAL) return null;
        Cam k = new Cam();
        k.id = id;
        k.c = c;
        k.front = facing == CameraMetadata.LENS_FACING_FRONT;
        k.jpeg = largest(map.getOutputSizes(ImageFormat.JPEG));
        Size[] yuv = map.getOutputSizes(ImageFormat.YUV_420_888);
        if (k.jpeg == null || yuv == null || yuv.length == 0) return null; // depth-only sensors
        for (Size s : yuv) {
            if (k.preview == null || Math.abs(s.getWidth() * s.getHeight() - 640 * 480)
                < Math.abs(k.preview.getWidth() * k.preview.getHeight() - 640 * 480)) k.preview = s;
        }
        k.manual = has(caps, CameraMetadata.REQUEST_AVAILABLE_CAPABILITIES_MANUAL_SENSOR);
        if (has(caps, CameraMetadata.REQUEST_AVAILABLE_CAPABILITIES_RAW)) k.raw = largest(map.getOutputSizes(ImageFormat.RAW_SENSOR));
        Integer o = c.get(CameraCharacteristics.SENSOR_ORIENTATION);
        k.orientation = o == null ? 0 : o;

        float[] focals = c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS);
        Float focal = focals != null && focals.length > 0 && focals[0] > 0 ? focals[0] : null;
        SizeF phys = c.get(CameraCharacteristics.SENSOR_INFO_PHYSICAL_SIZE);
        Size array = c.get(CameraCharacteristics.SENSOR_INFO_PIXEL_ARRAY_SIZE);
        Rect active = c.get(CameraCharacteristics.SENSOR_INFO_ACTIVE_ARRAY_SIZE);
        int jw = k.jpeg.getWidth(), jh = k.jpeg.getHeight();
        Double sw = null, sh = null, hfov = null, vfov = null;
        if (phys != null && phys.getWidth() > 0 && array != null && array.getWidth() > 0 && active != null && active.height() > 0) {
            // The JPEG is a centred crop of the active array, itself a part of the physical sensor.
            double aw = active.width(), ah = active.height(), aspect = (double) jw / jh;
            if (aw / ah > aspect) aw = ah * aspect; else ah = aw / aspect;
            sw = aw * phys.getWidth() / array.getWidth();
            sh = ah * phys.getHeight() / array.getHeight();
            if (focal != null) {
                hfov = Math.toDegrees(2 * Math.atan(Math.max(sw, sh) / 2 / focal));
                vfov = Math.toDegrees(2 * Math.atan(Math.min(sw, sh) / 2 / focal));
            }
        }
        Range<Integer> iso = c.get(CameraCharacteristics.SENSOR_INFO_SENSITIVITY_RANGE);
        Range<Long> exp = c.get(CameraCharacteristics.SENSOR_INFO_EXPOSURE_TIME_RANGE);
        k.json = Pure.map("id", id, "facing", k.front ? "front" : "back", "focal", focal, "sensorW", sw, "sensorH", sh,
            "pixelW", jw, "pixelH", jh, "hfov", hfov, "vfov", vfov,
            "isoMin", iso == null ? null : iso.getLower(), "isoMax", iso == null ? null : iso.getUpper(),
            "expMinNs", exp == null ? null : exp.getLower(), "expMaxNs", exp == null ? null : exp.getUpper(),
            "manual", k.manual, "raw", k.raw != null,
            "minFocus", c.get(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE), "orientation", k.orientation);
        return k;
    }
}
