package app.sky.observatory;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.TimeZone;

/** Json, the bars and the distance of rain, and when a rain alert is sent. Run with android/test/run.sh */
public final class RainTest {
    private static final long MIN = 60000L, T0 = 1798484400000L; // 28 Dec 2026, 21:00 in Israel
    private static int n, failed;

    private static void eq(Object want, Object got) {
        n++;
        if (want == null ? got == null : want.equals(got)) return;
        failed++;
        System.out.println("FAIL want " + want + " got " + got + "  " + new Throwable().getStackTrace()[1]);
    }

    private static Map<String, Object> look(String kind, long start, long stop, double p, double near) {
        return Json.map(Json.parse("{\"state\":\"ok\",\"kind\":\"" + kind + "\",\"start\":" + start + ",\"stop\":" + stop + ",\"p\":" + p + ",\"mm\":2,\"near\":" + near + "}"));
    }

    public static void main(String[] a) {
        Map<String, Object> j = Json.map(Json.parse(" {\"a\":[1,-2.5e2,true,null,\"\\u05d0\\n\\\"x\\\\\"],\"b\":{}} "));
        eq(1.0, Json.at(j.get("a"), 0));
        eq(-250.0, Json.at(j.get("a"), 1));
        eq("\u05d0\n\"x\\", Json.str(Json.list(j.get("a")).get(4)));
        eq(true, Double.isNaN(Json.at(j.get("a"), 9)));
        for (String bad : new String[] {"{", "[1,]", "{\"a\":}", "\"x", "", "nul", "[1] 2"}) {
            boolean threw = false;
            try { Json.parse(bad); } catch (RuntimeException e) { threw = true; }
            eq(true, threw || Json.parse(bad) == null);
        }

        // bars: 18 of them, dry ones are exactly 0
        double[][] s = new double[46][];
        for (int i = 0; i < 46; i++) s[i] = new double[] {i * 2, i >= 10 && i < 20 ? .9 : 0, 3};
        List<Object> b = Nowcast.bars(s, 0);
        eq(18, b.size());
        eq(0.0, Json.at(b.get(0), 0));
        eq(true, Json.at(b.get(5), 0) > .4 && Json.at(b.get(5), 0) < .6 && Math.abs(Json.at(b.get(5), 1) - 3) < .02);

        // the nearest rain; a single pixel is noise
        byte[] f = new byte[512 * 512];
        eq(-1.0, Nowcast.near(f, 256, 256, 1));
        f[256 * 512 + 300] = 30;
        eq(-1.0, Nowcast.near(f, 256, 256, 1));
        f[256 * 512 + 301] = 30;
        eq(44.0, Nowcast.near(f, 256, 256, 1));

        // one alert for each rain
        RainRule.Memory m = new RainRule.Memory();
        long t = T0;
        eq(0, RainRule.step(m, look("dry", 0, 0, 0, 60), t));
        eq(15, RainRule.next(m, look("dry", 0, 0, 0, 60)));
        eq(1, RainRule.step(m, look("coming", t + 25 * MIN, t + 50 * MIN, .7, 20), t += 15 * MIN));
        eq(0, RainRule.step(m, look("coming", t + 5 * MIN, t + 30 * MIN, .8, 5), t += 20 * MIN));
        eq(0, RainRule.step(m, look("raining", t, t + 10 * MIN, .8, 0), t += 20 * MIN));
        eq(0, RainRule.step(m, look("dry", 0, 0, 0, 3), t += 20 * MIN));
        eq(0, RainRule.step(m, look("raining", t, t + 10 * MIN, .8, 0), t += 20 * MIN)); // a break of twenty minutes is the same rain
        eq(0, RainRule.step(m, look("dry", 0, 0, 0, 9), t += 20 * MIN));
        eq(0, RainRule.step(m, look("dry", 0, 0, 0, 30), t += 41 * MIN));
        eq(false, m.told);
        eq(1, RainRule.step(m, look("coming", t + 40 * MIN, 0, .6, 20), t += 20 * MIN));
        // rain that nobody saw coming; and rain that was there before the first look
        m = new RainRule.Memory();
        RainRule.step(m, look("dry", 0, 0, 0, 60), t);
        eq(2, RainRule.step(m, look("raining", t, 0, .8, 0), t + 15 * MIN));
        eq(0, RainRule.step(new RainRule.Memory(), look("raining", t, 0, .8, 0), t));
        m = new RainRule.Memory();
        m.seen = t - 9 * 60 * MIN; // after a silent night
        eq(0, RainRule.step(m, look("raining", t, 0, .8, 0), t));
        // unlikely, far ahead, or unknown: silence
        m = new RainRule.Memory();
        eq(0, RainRule.step(m, look("coming", t + 20 * MIN, 0, .35, 20), t));
        eq(0, RainRule.step(m, look("coming", t + 80 * MIN, 0, .7, 20), t));
        eq(0, RainRule.step(m, look("maybe", 0, 0, .4, 9), t));
        eq(0, RainRule.step(m, Collections.<String, Object>singletonMap("state", "fail"), t));
        eq(false, m.told);
        eq(10, RainRule.next(m, look("maybe", 0, 0, 0, 5)));
        eq(10, RainRule.next(m, look("dry", 0, 0, 0, 5)));
        eq(60, RainRule.next(m, look("dry", 0, 0, 0, -1)));
        eq(60, RainRule.next(m, look("dry", 0, 0, 0, 200)));
        eq(20, RainRule.next(m, look("raining", 0, 0, 0, 0)));
        eq(20, RainRule.next(m, Collections.<String, Object>singletonMap("state", "fail")));
        eq(720, RainRule.next(m, Collections.<String, Object>singletonMap("state", "none")));

        // silence
        TimeZone il = TimeZone.getTimeZone("Asia/Jerusalem");
        eq(0L, RainRule.silentUntil(T0, il, 0, 6, null));
        eq(0L, RainRule.silentUntil(T0, il, 5, 5, null));
        eq(T0 + 10 * 60 * MIN, RainRule.silentUntil(T0, il, 20, 7, null));
        eq(T0 + 9 * 60 * MIN, RainRule.silentUntil(T0 + 4 * 60 * MIN, il, 0, 6, null));
        eq(T0 + 9 * 60 * MIN, RainRule.silentUntil(T0 + 4 * 60 * MIN, il, 22, 6, null));
        eq(T0 + 100, RainRule.silentUntil(T0, il, 0, 0, Json.parse("[[" + (T0 - 5) + "," + (T0 + 100) + "]]")));

        // words
        String[] w = RainRule.words(look("coming", T0 + 21 * MIN, T0 + 55 * MIN, .7, 9), 1, true, "חיפה", il, T0);
        eq("גשם בעוד 20 דקות", w[0]);
        eq("גשם באזור חיפה סביב 21:21, למשך כ-35 דקות. לפי מכ״ם הגשם.", w[1]);
        w = RainRule.words(look("coming", T0 + 40 * MIN, 0, .55, 9), 1, false, "Haifa", il, T0);
        eq("Maybe rain in 40 minutes", w[0]);
        eq("Rain near Haifa around 21:40. From the rain radar.", w[1]);
        eq("מתחיל לרדת גשם", RainRule.words(look("raining", T0, 0, .8, 0), 2, true, "", il, T0)[0]);
        eq("גשם בדקות הקרובות", RainRule.words(look("coming", T0 + 2 * MIN, 0, .8, 0), 1, true, "", il, T0)[0]);

        System.out.println("RainTest: " + n + " checks, " + failed + " failed");
        if (failed > 0) System.exit(1);
    }
}
