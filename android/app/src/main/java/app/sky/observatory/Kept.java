package app.sky.observatory;

import android.content.Context;
import android.util.Log;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Collections;
import java.util.Map;

/** Small JSON files that widgets and rain alerts read while the app is closed. */
final class Kept {
    static final String DATA = "widgets.json", WEATHER = "weather.json", RAIN = "rain.json";

    private Kept() {}

    private static File file(Context c, String name) { return new File(c.getFilesDir(), "kept-" + name); }

    /** An empty map when there is none, or it cannot be read. */
    static synchronized Map<String, Object> read(Context c, String name) {
        File f = file(c, name);
        if (!f.isFile()) return Collections.emptyMap();
        try (InputStream in = new FileInputStream(f)) {
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] buf = new byte[32768];
            for (int n; (n = in.read(buf)) >= 0; ) b.write(buf, 0, n);
            return Json.map(Json.parse(b.toString("UTF-8")));
        } catch (IOException | RuntimeException e) {
            Log.w("Sky", "kept " + name, e);
            return Collections.emptyMap();
        }
    }

    /** Whole or not at all. */
    static synchronized boolean write(Context c, String name, String json) {
        File f = file(c, name), t = new File(f.getPath() + ".new");
        try {
            try (OutputStream o = new FileOutputStream(t)) { o.write(json.getBytes("UTF-8")); }
            return t.renameTo(f);
        } catch (IOException e) {
            Log.w("Sky", "kept " + name, e);
            return false;
        }
    }
}
