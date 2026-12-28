package app.sky.observatory;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Log;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.regex.Pattern;
import javax.net.ssl.HttpsURLConnection;

/** Forecast and rain radar while the page is closed. The same services, addresses and rounding of the position as in the page (store.js, radar.js). */
final class Feeds {
    private static final Pattern FRAME = Pattern.compile("/v2/radar/\\w+");
    private static final Object WX = new Object(), RADAR = new Object();

    private Feeds() {}

    private static byte[] bytes(String url) throws IOException {
        if (!Pure.hostAllowed(url)) throw new IOException("address not allowed");
        HttpsURLConnection c = (HttpsURLConnection) new URL(url).openConnection();
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(8000);
        c.setReadTimeout(10000);
        c.setUseCaches(false);
        c.setRequestProperty("User-Agent", "SkyObservatory/3 (Android app, personal use)");
        try {
            if (c.getResponseCode() != 200) throw new IOException("status " + c.getResponseCode());
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] buf = new byte[32768];
            try (InputStream in = c.getInputStream()) {
                for (int n; (n = in.read(buf)) >= 0; ) {
                    b.write(buf, 0, n);
                    if (b.size() > 3000000) throw new IOException("too large");
                }
            }
            return b.toByteArray();
        } finally {
            c.disconnect();
        }
    }

    /** Where to look, as the page left it: {lat, lon}, or null before the first opening. */
    static double[] place(Context c) {
        SharedPreferences p = c.getSharedPreferences("place", Context.MODE_PRIVATE);
        if (!p.contains("lat")) return null;
        return new double[] {Double.longBitsToDouble(p.getLong("lat", 0)), Double.longBitsToDouble(p.getLong("lon", 0))};
    }

    static void setPlace(Context c, double lat, double lon) {
        if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return;
        c.getSharedPreferences("place", Context.MODE_PRIVATE).edit().putLong("lat", Double.doubleToLongBits(lat)).putLong("lon", Double.doubleToLongBits(lon)).commit();
    }

    private static boolean same(Map<String, Object> m, double[] p) { return Json.num(m.get("forLat"), 999) == p[0] && Json.num(m.get("forLon"), 999) == p[1]; }

    /** The forecast, asked for again only when it is older than maxAge. */
    static void weather(Context c, long maxAge) {
        synchronized (WX) {
            double[] p = place(c);
            if (p == null) return;
            Map<String, Object> old = Kept.read(c, Kept.WEATHER);
            long now = System.currentTimeMillis(), age = now - (long) Json.num(old.get("got"), 0);
            if (same(old, p) && age >= 0 && age < maxAge) return;
            try {
                String t = new String(bytes(String.format(Locale.ROOT, "https://api.open-meteo.com/v1/forecast?latitude=%.2f&longitude=%.2f&current=temperature_2m,weather_code"
                    + "&hourly=temperature_2m,weather_code,precipitation_probability&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max"
                    + "&timeformat=unixtime&timezone=auto&forecast_days=8", p[0], p[1])), "UTF-8").trim();
                if (Json.list(Json.map(Json.map(Json.parse(t)).get("hourly")).get("time")).size() < 24) throw new IOException("format");
                Kept.write(c, Kept.WEATHER, "{\"got\":" + now + ",\"forLat\":" + p[0] + ",\"forLon\":" + p[1] + "," + t.substring(1));
            } catch (IOException | RuntimeException e) {
                Log.w("Sky", "forecast: " + e.getMessage());
            }
        }
    }

    private static int[] pixels(byte[] png) throws IOException {
        Bitmap b = BitmapFactory.decodeByteArray(png, 0, png.length);
        if (b == null || b.getWidth() != Nowcast.N || b.getHeight() != Nowcast.N) throw new IOException("picture");
        int[] px = new int[Nowcast.N * Nowcast.N];
        b.getPixels(px, 0, Nowcast.N, 0, 0, Nowcast.N, Nowcast.N);
        b.recycle();
        return px;
    }

    private static Map<String, Object> say(Context c, double[] p, String state, Object... more) {
        Map<String, Object> m = Pure.map("state", state, "at", System.currentTimeMillis(), "forLat", p[0], "forLon", p[1]);
        for (int i = 0; i + 1 < more.length; i += 2) m.put((String) more[i], more[i + 1]);
        Kept.write(c, Kept.RAIN, Pure.json(m));
        return Kept.read(c, Kept.RAIN);
    }

    /**
     * What the radar says for the coming hour and a half: state ok, none (no radar here), old or fail; with ok also kind, start and stop in
     * milliseconds (stop 0: not within sight), p, mm, bars, and near: kilometres to the nearest rain, -1 for none in the picture.
     */
    static Map<String, Object> radar(final Context c, long maxAge) {
        synchronized (RADAR) {
            final double[] p = place(c);
            if (p == null) return java.util.Collections.emptyMap();
            Map<String, Object> old = Kept.read(c, Kept.RAIN);
            long since = System.currentTimeMillis() - (long) Json.num(old.get("at"), 0);
            if (same(old, p) && since >= 0 && since < maxAge && !"fail".equals(old.get("state"))) return old;
            if (Math.abs(p[0]) > 80) return say(c, p, "none");
            ExecutorService pool = Executors.newFixedThreadPool(5);
            try {
                double cla = Math.round(p[0] * 10) / 10.0, clo = Math.round(p[1] * 10) / 10.0;
                final String at = String.format(Locale.ROOT, "%.1f/%.1f", cla, clo), host = "https://tilecache.rainviewer.com";
                double[] P = Nowcast.merc(p[0], p[1]), Q = Nowcast.merc(cla, clo);
                double x = Nowcast.N / 2.0 + P[0] - Q[0], y = Nowcast.N / 2.0 + P[1] - Q[1], km = Nowcast.kmPx(p[0]);
                SharedPreferences cover = c.getSharedPreferences("cover", Context.MODE_PRIVATE);
                String ck = p[0] + "/" + p[1];
                if (!cover.contains(ck)) {
                    int[] m = pixels(bytes(host + "/v2/coverage/0/512/7/" + at + "/0/0_0.png"));
                    cover.edit().clear().putBoolean(ck, m[(int) Math.round(y) * Nowcast.N + (int) Math.round(x)] >>> 24 < 128).apply(); // clear pixels are covered
                }
                if (!cover.getBoolean(ck, true)) return say(c, p, "none");
                List<Object> past = Json.list(Json.map(Json.map(Json.parse(new String(bytes("https://api.rainviewer.com/public/weather-maps.json"), "UTF-8"))).get("radar")).get("past"));
                List<Future<byte[]>> jobs = new ArrayList<Future<byte[]>>();
                List<Double> when = new ArrayList<Double>();
                for (int i = Math.max(0, past.size() - 5); i < past.size(); i++) {
                    Map<String, Object> f = Json.map(past.get(i));
                    final String path = Json.str(f.get("path"));
                    if (!FRAME.matcher(path).matches()) continue;
                    when.add(Json.num(f.get("time"), 0));
                    jobs.add(pool.submit(new Callable<byte[]>() { @Override public byte[] call() throws IOException { return Nowcast.decode(pixels(bytes(host + path + "/512/7/" + at + "/2/0_0.png"))); } }));
                }
                if (jobs.size() < 2) throw new IOException("format");
                byte[][] z = new byte[jobs.size()][];
                double[] t = new double[z.length];
                for (int i = 0; i < z.length; i++) { z[i] = jobs.get(i).get(25, TimeUnit.SECONDS); t[i] = when.get(i); }
                long now = System.currentTimeMillis();
                double age = (now / 1000.0 - t[z.length - 1]) / 60;
                if (age > 40 || age < -10) return say(c, p, "old");
                byte[] last = z[z.length - 1];
                double[][] s = Nowcast.series(last, Nowcast.motion(z, t), x, y, km, Math.max(0, age));
                if (s.length < 20) return say(c, p, "none");
                Nowcast.Read r = Nowcast.read(s);
                return say(c, p, "ok", "at", now, "kind", r.kind, "start", now + r.start * 60000L, "stop", r.stop < 0 ? 0L : now + r.stop * 60000L, "p", Nowcast.chance(r.chance), "mm", r.mm,
                    "bars", Nowcast.bars(s), "near", Nowcast.near(last, x, y, km));
            } catch (IOException | RuntimeException | ExecutionException | TimeoutException e) {
                Log.w("Sky", "radar: " + e.getMessage());
                return same(old, p) && "ok".equals(old.get("state")) ? java.util.Collections.<String, Object>singletonMap("state", "fail") : say(c, p, "fail"); // widgets go on with the last picture while it is fresh
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return java.util.Collections.<String, Object>singletonMap("state", "fail");
            } finally {
                pool.shutdownNow();
            }
        }
    }
}
