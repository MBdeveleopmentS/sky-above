package app.sky.observatory;

import java.util.Calendar;
import java.util.Map;
import java.util.TimeZone;

/** When to look at the radar again, and when a look deserves a notification. One notification for each rain. No Android here. */
final class RainRule {
    static final int NOTHING = 0, COMING = 1, HERE = 2;
    private static final long MIN = 60000L, FORGET = 40 * MIN;

    /** told: this rain was announced (or was already falling). dryAt: since when it has been dry again. seen: the last look. */
    static final class Memory {
        boolean told;
        long dryAt, seen;
    }

    private RainRule() {}

    static int step(Memory m, Map<String, Object> r, long now) {
        if (!"ok".equals(r.get("state"))) return NOTHING;
        boolean watched = m.seen > 0 && now - m.seen < 100 * MIN && now >= m.seen;
        m.seen = now;
        boolean raining = "raining".equals(r.get("kind")), soon = "coming".equals(r.get("kind")) && Json.num(r.get("p"), 0) >= .4 && Json.num(r.get("start"), 0) - now <= 60 * MIN;
        if (!raining && !soon) {
            if (m.told && m.dryAt == 0) m.dryAt = now;
            if (m.told && now - m.dryAt >= FORGET) { m.told = false; m.dryAt = 0; }
            return NOTHING;
        }
        m.dryAt = 0;
        if (m.told) return NOTHING;
        m.told = true;
        return soon ? COMING : watched ? HERE : NOTHING; // rain that was falling before anyone looked is no news
    }

    /** Minutes until the next look. Rain seldom travels faster than 80 km/h, so far rain leaves time to rest. */
    static int next(Memory m, Map<String, Object> r) {
        Object s = r.get("state");
        if ("none".equals(s)) return 12 * 60;
        if (!"ok".equals(s)) return 20;
        String k = Json.str(r.get("kind"));
        if (k.equals("raining") || m.told) return 20;
        if (!k.equals("dry")) return 10;
        double d = Json.num(r.get("near"), 60); // a look by the page does not say how far
        return d < 0 ? 60 : (int) Math.max(10, Math.min(60, d / 80 * 60 - 30));
    }

    /** When the silence that covers now ends, or 0. from and to: quiet hours, equal for none; off: [[start, end]] in milliseconds. */
    static long silentUntil(long now, TimeZone tz, int from, int to, Object off) {
        long end = 0;
        for (Object o : Json.list(off)) if (now >= Json.at(o, 0) && now < Json.at(o, 1)) end = Math.max(end, (long) Json.at(o, 1));
        if (from != to) {
            Calendar c = Calendar.getInstance(tz);
            c.setTimeInMillis(now);
            int h = c.get(Calendar.HOUR_OF_DAY);
            if (from < to ? h >= from && h < to : h >= from || h < to) {
                if (h >= to) c.add(Calendar.DAY_OF_MONTH, 1);
                c.set(Calendar.HOUR_OF_DAY, to);
                c.set(Calendar.MINUTE, 0);
                c.set(Calendar.SECOND, 0);
                end = Math.max(end, c.getTimeInMillis());
            }
        }
        return end;
    }

    /** {title, body} */
    static String[] words(Map<String, Object> r, int what, boolean he, String place, TimeZone tz, long now) {
        double mm = Json.num(r.get("mm"), 1), a = Json.num(r.get("start"), now), b = Json.num(r.get("stop"), 0);
        String kind = mm < 1 ? he ? "גשם קל" : "light rain" : mm < 5 ? he ? "גשם" : "rain" : mm < 15 ? he ? "גשם חזק" : "heavy rain" : he ? "גשם חזק מאוד" : "very heavy rain";
        java.text.SimpleDateFormat f = new java.text.SimpleDateFormat("HH:mm", java.util.Locale.ROOT);
        f.setTimeZone(tz);
        int in = Math.max(5, (int) Math.round((a - now) / MIN / 5) * 5);
        boolean sure = Json.num(r.get("p"), 0) >= .6;
        String title = what == HERE ? he ? "מתחיל לרדת גשם" : "Rain is starting" : a - now < 5 * MIN ? he ? "גשם בדקות הקרובות" : "Rain within minutes"
            : he ? (sure ? "גשם בעוד " : "אולי גשם בעוד ") + in + " דקות" : (sure ? "Rain in " : "Maybe rain in ") + in + " minutes";
        double long_ = b == 0 ? 0 : (b - Math.max(a, now)) / MIN;
        int l = Math.max(5, (int) Math.round(long_ / 5) * 5);
        String dur = b == 0 ? "" : long_ < 8 ? he ? ", לכמה דקות" : ", for a few minutes" : he ? ", למשך כ-" + l + " דקות" : ", for about " + l + " minutes";
        String first = kind.substring(0, 1).toUpperCase(java.util.Locale.ENGLISH) + kind.substring(1);
        String at = what == HERE ? "" : he ? " סביב " + f.format(new java.util.Date((long) a)) : " around " + f.format(new java.util.Date((long) a));
        String where = place.isEmpty() ? "" : he ? " באזור " + place : " near " + place;
        return new String[] {title, first + where + at + dur + (he ? ". לפי מכ״ם הגשם." : ". From the rain radar.")};
    }
}
