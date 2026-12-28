package app.sky.observatory;

import java.util.Arrays;

/** Run with android/test/run.sh */
public final class PureTest {
    private static int n, failed;

    private static void eq(Object want, Object got) {
        n++;
        if (want == null ? got == null : want.equals(got)) return;
        failed++;
        System.out.println("FAIL want " + want + " got " + got + "  " + new Throwable().getStackTrace()[1]);
    }

    public static void main(String[] a) {
        // paths
        eq("index.html", Pure.assetPath("/"));
        eq("index.html", Pure.assetPath(null));
        eq("data/k/a b.json", Pure.assetPath("/data/k/a%20b.json"));
        eq("data/\u05d0.json", Pure.assetPath("/data/%D7%90.json"));
        for (String bad : new String[] {"/../AndroidManifest.xml", "/data/../../x", "/%2e%2e/x", "/data/%2E%2E%2Fx", "/a%5C..%5Cx", "/a//b",
            "/.git/config", "/a/", "/a%00.js", "/%zz", "/%4", "/%ff", "/data/."}) eq(null, Pure.assetPath(bad));
        eq("%2e%2e/x", Pure.assetPath("/%252e%252e/x")); // decoded once only, so an ordinary (missing) name

        eq("SKY_1.jpg", Pure.photoName("SKY_1.jpg"));
        eq("SKY_1.jpg", Pure.photoName("https://sky.app/files/SKY_1.jpg"));
        for (String bad : new String[] {null, "", ".x", "..", "a/b", "a\\b", "https://evil.com/files/a.jpg", "a%2fb", "a b"}) eq(null, Pure.photoName(bad));

        eq("export", Pure.exportName(null));
        eq("export", Pure.exportName(" ... "));
        eq("_etc_passwd", Pure.exportName("../etc/passwd".replace("..", "")));
        eq("_.._x", Pure.exportName("/../x"));
        eq("\u05d9\u05d5\u05de\u05df 1.csv", Pure.exportName("\u05d9\u05d5\u05de\u05df 1.csv"));
        char[] many = new char[300];
        Arrays.fill(many, 'x');
        String cut = Pure.exportName(new String(many) + ".json");
        eq(100, cut.length());
        eq(true, cut.endsWith(".json"));
        for (String s : new String[] {"a", ". . a", "..  .b/c", new String(many) + " .pdf", "\u202eabc", "\ud83d\ude00"}) {
            String once = Pure.exportName(s);
            eq(once, Pure.exportName(once)); // ShareProvider relies on this
            eq(false, once.contains("/") || once.startsWith("."));
        }

        // hosts
        for (String ok : new String[] {"https://api.open-meteo.com/v1/forecast?a=1", "https://celestrak.org", "https://ssd-api.jpl.nasa.gov:443/x",
            "https://celestrak.org?x", "https://services.swpc.noaa.gov/products/a.json",
            "https://overpass-api.de/api/interpreter?data=x", "https://he.wikipedia.org/w/api.php?x", "https://images-api.nasa.gov/search?q=x", "https://api.rainviewer.com/public/weather-maps.json", "https://tilecache.rainviewer.com/v2/radar/a/512/7/32.0/34.8/2/0_0.png"}) eq(true, Pure.hostAllowed(ok));
        for (String bad : new String[] {null, "", "http://celestrak.org/", "https://celestrak.org.evil.com/", "https://celestrak.org@evil.com/",
            "https://celestrak.org:443@evil.com/", "https://celestrak.org:8443/", "https://celestrak.org\\@evil.com/", "https://evil.com/https://celestrak.org/",
            "https://x.celestrak.org/", "HTTPS://celestrak.org/", "https://celestrak.org/a b", "https://celestrak.org/\n", "file:///etc/hosts",
            "https://celestrak.org#@evil.com"}) eq(false, Pure.hostAllowed(bad));

        eq(true, Pure.ownUrl("https://sky.app/x"));
        eq(true, Pure.ownUrl("https://sky.app"));
        for (String bad : new String[] {null, "http://sky.app/", "https://sky.app.evil.com/", "https://sky.app@evil.com/", "https://sky.app:1/"}) eq(false, Pure.ownUrl(bad));

        // links
        eq("skyabove://object/M%2031", Pure.safeLink("skyabove://object/M%2031"));
        eq("skyabove://event/a1", Pure.safeLink("skyabove://event/a1"));
        for (String bad : new String[] {null, "skyabove://object/", "skyabove://other/x", "https://sky.app/", "skyabove://view/<x>", "skyabove://view/a b"}) eq(null, Pure.safeLink(bad));

        // JSON
        eq("{\"a\":1,\"b\":null,\"c\":[1.5,true,\"x\"],\"d\":null}", Pure.json(Pure.map("a", 1, "b", null, "c", Arrays.asList(1.5, true, "x"), "d", Double.NaN)));
        eq("[0.5,null]", Pure.json(new float[] {0.5f, Float.POSITIVE_INFINITY}));
        eq("\"\\u003c/script\\u003e\\\"\\\\\\n\\u2028\\u0000\\u0027\"", Pure.json("</script>\"\\\n\u2028\0'"));
        eq("\"\u05e9\ud83d\ude00\"", Pure.json("\u05e9\ud83d\ude00"));
        eq("\"\\ud83d\"", Pure.json("\ud83d"));
        eq("\"\\ude00\\ud83d\"", Pure.json("\ude00\ud83d"));
        eq("window.__native&&window.__native(\"a\",{\"x\":1})", Pure.script("a", Pure.json(Pure.map("x", 1))));

        eq("text/javascript", Pure.mime("vision-worker.js"));
        eq("font/woff2", Pure.mime("fonts/a.WOFF2"));
        eq("application/octet-stream", Pure.mime("x"));

        // alarms: even when every wake-up is as late as Android may make it (3/4 of the lead), the end is within minutes
        long at = 24 * 3600000L, now = 0;
        int wakes = 0;
        while (now < at && wakes < 100) {
            long w = Pure.nextWake(now, at);
            eq(true, w > now && w <= at);
            now = w + (w - now) * 3 / 4;
            wakes++;
        }
        eq(true, now - at <= 8 * 60000L);
        eq(true, wakes < 12);
        eq(5L, Pure.nextWake(5, 3));

        System.out.println(n + " checks, " + failed + " failed");
        if (failed > 0) System.exit(1);
    }
}
