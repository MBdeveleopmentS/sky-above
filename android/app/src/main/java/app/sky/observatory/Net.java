package app.sky.observatory;

import android.content.Context;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import javax.net.ssl.HttpsURLConnection;

/** GET only, HTTPS only, listed hosts only. */
final class Net {
    private static final int CAP = 12 * 1024 * 1024;
    private static final long TOTAL_MS = 60000;
    private final Context ctx;
    private final Emitter out;
    private final ExecutorService pool = Executors.newFixedThreadPool(3);

    Net(Context c, Emitter out) {
        ctx = c;
        this.out = out;
    }

    void get(final String id, final String url) {
        try {
            pool.execute(new Runnable() {
                @Override public void run() { load(id, url); }
            });
        } catch (RejectedExecutionException ignored) { /* the activity is closing */ }
    }

    void destroy() { pool.shutdownNow(); }

    private void load(String id, String url) {
        HttpsURLConnection c = null;
        try {
            long end = System.nanoTime() + TOTAL_MS * 1000000L;
            for (int hop = 0; ; hop++) {
                if (hop > 3 || !Pure.hostAllowed(url)) { fail(id, "blocked", R.string.net_blocked); return; }
                c = (HttpsURLConnection) new URL(url).openConnection();
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(15000);
                c.setReadTimeout(20000);
                c.setUseCaches(false);
                c.setRequestProperty("User-Agent", "SkyObservatory/3 (Android app, personal use)");
                int status = c.getResponseCode();
                String to = c.getHeaderField("Location");
                if ((status == 301 || status == 302 || status == 303 || status == 307 || status == 308) && to != null) {
                    url = new URL(new URL(url), to).toString();
                    c.disconnect();
                    continue;
                }
                InputStream in = status >= HttpURLConnection.HTTP_BAD_REQUEST ? c.getErrorStream() : c.getInputStream();
                byte[] raw = in == null ? new byte[0] : read(in, end);
                if (raw == null) { fail(id, "large", R.string.net_large); return; }
                boolean picture = String.valueOf(c.getContentType()).startsWith("image/"); // radar pictures; text otherwise
                out.emit("http", "id", id, "status", status, "b64", picture, "body", picture ? Base64.encodeToString(raw, Base64.NO_WRAP) : new String(raw, "UTF-8"));
                return;
            }
        } catch (IOException e) {
            fail(id, "network", R.string.net_failed);
        } catch (RuntimeException e) {
            fail(id, "network", R.string.net_failed);
        } catch (OutOfMemoryError e) {
            fail(id, "large", R.string.net_large);
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** Null when over the cap (counted after decompression). */
    private static byte[] read(InputStream in, long end) throws IOException {
        try {
            ByteArrayOutputStream b = new ByteArrayOutputStream(65536);
            byte[] buf = new byte[32768];
            for (int n; (n = in.read(buf)) >= 0; ) {
                if (b.size() + n > CAP) return null;
                if (System.nanoTime() > end) throw new IOException("time limit");
                b.write(buf, 0, n);
            }
            return b.toByteArray();
        } finally {
            in.close();
        }
    }

    private void fail(String id, String code, int msg) {
        out.emit("http", "id", id, "status", 0, "body", "", "error", code, "message", Msg.get(ctx, msg));
    }
}
