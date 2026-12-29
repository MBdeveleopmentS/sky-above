package app.sky.observatory;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;

/**
 * The home screen widgets. d: what the page worked out for the coming two weeks (widgets.js); wx: the last forecast from Open-Meteo; rain: the
 * last look at the radar (RainWatch). Any of them may be empty. No Android here.
 */
final class Faces {
    static final String[] KINDS = {"forecast", "rain", "tonight", "moon", "sky", "article", "station", "event", "days"};
    /** Backgrounds. */
    static final int DARK = 0, LIGHT = 1, GLASS = 2;
    /** The button that brings fresh data: at rest, working, done, no connection. */
    static final int REST = 0, BUSY = 1, DONE = 2, LOST = 3;
    private final int INK, DIM, FAINT, BLUE, BAR, SIG, ICON, DRY;
    private static final long HOUR = 3600000L, DAY = 24 * HOUR;
    private final Pen p;
    private final Map<String, Object> d, wx, rain;
    private final double w, h;
    private final long now;
    private final boolean he, imperial;
    private final TimeZone tz;
    /** Where a tap leads, and what a screen reader says. */
    String link = "skyabove://view/home", spoken = "";

    /** Room kept at the top corner for that button. */
    private double e;
    private boolean soon;

    private Faces(int style, Pen p, double w, double h, Map<String, Object> d, Map<String, Object> wx, Map<String, Object> rain, long now) {
        this.p = p;
        this.w = w;
        this.h = h;
        this.d = d;
        this.wx = wx;
        this.rain = rain;
        this.now = now;
        boolean l = style == LIGHT;
        INK = l ? 0xff14181e : 0xfff4f5f7;
        DIM = l ? 0xff56606c : 0xffadb3bd;
        FAINT = l ? 0xff737d89 : 0xff8b929d;
        BLUE = l ? 0xff15649f : 0xffa9d8fb;
        BAR = l ? 0xff2b80c2 : 0xff6fb4e8;
        SIG = l ? 0xffc2391a : 0xffff7a59;
        ICON = l ? 0xff3d4651 : 0xffd5dae2;
        DRY = l ? 0xffcfd6de : 0xff39424e;
        he = !"en".equals(d.get("lang"));
        imperial = Json.yes(d.get("f"));
        String z = Json.str(d.get("tz"));
        tz = z.isEmpty() ? TimeZone.getDefault() : TimeZone.getTimeZone(z);
    }

    /** How many times smaller than usual to draw, where a home screen allows less room than a kind needs. */
    static double shrink(String kind, double w, double h) {
        boolean tiny = kind.equals("forecast") || kind.equals("rain") || kind.equals("moon"), tall = kind.equals("sky") || kind.equals("article");
        return Math.max(1, Math.max((tiny ? 56 : tall ? 110 : 130) / w, (tiny ? 48 : tall ? 100 : 56) / h));
    }

    /** turn: which article, moved on by the button. */
    static Faces draw(String kind, Pen p, double w, double h, Map<String, Object> d, Map<String, Object> wx, Map<String, Object> rain, long now, int turn, int style, int button) {
        Faces f = new Faces(style, p, w, h, d, wx, rain, now);
        int a = style == LIGHT ? 0xffffffff : style == GLASS ? 0x8007090d : 0xff12161d, b = style == LIGHT ? 0xfff2f5f8 : style == GLASS ? 0x8007090d : 0xff090b0f;
        if (!kind.equals("article") || d.isEmpty()) p.box(0, 0, w, h, 24, a, b);
        if (hasButton(kind, w, h) && !d.isEmpty()) { f.e = 26; f.button(button); }
        if (d.isEmpty()) f.empty(f.t("פתח את האפליקציה פעם אחת כדי להתחיל", "Open the app once to begin"));
        else if (kind.equals("forecast")) f.forecast();
        else if (kind.equals("rain")) f.rain();
        else if (kind.equals("tonight")) f.tonight();
        else if (kind.equals("moon")) f.moon();
        else if (kind.equals("sky")) f.sky();
        else if (kind.equals("article")) f.article(turn, style, a, b);
        else if (kind.equals("station")) f.station();
        else if (kind.equals("days")) f.days();
        else f.event();
        return f;
    }

    /** On widgets of one cell there is no room; the encyclopedia has its own arrow there. */
    static boolean hasButton(String kind, double w, double h) { return !kind.equals("article") && w >= 150 && h >= 48; }

    private void button(int state) {
        double cx = he ? 19 : w - 19, cy = h < 70 ? 15 : 19, R = 5.6;
        int c = state == REST ? FAINT : state == LOST ? SIG : BLUE;
        if (state == DONE) { p.line(cx - 5, cy + .5, cx - 1.5, cy + 4, 2, c); p.line(cx - 1.5, cy + 4, cx + 5.5, cy - 4, 2, c); return; }
        if (state == LOST) { p.line(cx, cy - 6, cx, cy + 1, 2.2, c); p.disc(cx, cy + 5, 1.4, c); return; }
        if (state == BUSY) { for (int i = -1; i < 2; i++) p.disc(cx + i * 6, cy, 1.9, c); return; }
        double a0 = -50, x0 = 0, y0 = 0;
        for (int i = 0; i <= 18; i++) { // an open circle with an arrowhead
            double a = Math.toRadians(a0 + i * 16), X = cx + R * Math.cos(a), Y = cy + R * Math.sin(a);
            if (i > 0) p.line(x0, y0, X, Y, 1.7, c);
            x0 = X;
            y0 = Y;
        }
        double X = cx + R * Math.cos(Math.toRadians(a0)), Y = cy + R * Math.sin(Math.toRadians(a0));
        p.poly(new double[] {X + 2.6, Y - 4.2, X + 2.6, Y + 2.2, X - 3.8, Y + 2.2}, c);
    }

    // ---------- small tools ----------

    private String t(String a, String b) { return he ? a : b; }

    private double x(double fromStart) { return he ? w - fromStart : fromStart; }

    private int start() { return he ? Pen.RIGHT : Pen.LEFT; }

    private int end() { return -start(); }

    /** Text from the reading side. A mark keeps mixed lines in the right order. */
    private void say(String s, double from, double y, double size, boolean bold, int color) { p.text(mark(s), x(from), y, size, bold, color, start()); }

    private void sayEnd(String s, double fromEnd, double y, double size, boolean bold, int color) { p.text(mark(s), x(w - fromEnd), y, size, bold, color, end()); }

    private void mid(String s, double cx, double y, double size, boolean bold, int color) { p.text(mark(s), cx, y, size, bold, color, Pen.CENTER); }

    private String mark(String s) { return (he ? "\u200f" : "\u200e") + s; }

    private String cut(String s, double max, double size, boolean bold) {
        if (p.width(s, size, bold) <= max) return s;
        int n = s.length();
        while (n > 1 && p.width(s.substring(0, n).trim() + "…", size, bold) > max) n--;
        return s.substring(0, n).trim() + "…";
    }

    /** The words after the last comma go first when there is no room. */
    private String brief(String s, double max, double size, boolean bold) {
        while (p.width(s, size, bold) > max && s.contains(", ")) s = s.substring(0, s.lastIndexOf(", "));
        return cut(s, max, size, bold);
    }

    private List<String> wrap(String s, double max, double size, boolean bold, int lines) {
        List<String> o = new ArrayList<String>();
        String l = "";
        for (String q : s.trim().split("\\s+")) {
            String n = l.isEmpty() ? q : l + " " + q;
            if (l.isEmpty() || p.width(n, size, bold) <= max) { l = n; continue; }
            if (o.size() == lines - 1) { o.add(cut(l + " " + q + " …", max, size, bold)); return o; }
            o.add(l);
            l = q;
        }
        if (!l.isEmpty()) o.add(cut(l, max, size, bold));
        return o;
    }

    /** Wrapped lines; returns the baseline after the last one. */
    private double para(String s, double from, double y, double max, double size, boolean bold, int color, int lines) {
        for (String l : wrap(s, max, size, bold, Math.max(1, lines))) { say(l, from, y, size, bold, color); y += size * 1.28; }
        return y;
    }

    /** The largest size up to big at which the words fit on one line, else small. */
    private double fit(String s, double max, double big, double small, boolean bold) {
        while (big > small && p.width(s, big, bold) > max) big -= .5;
        return big;
    }

    private String time(double ms, String pattern) {
        SimpleDateFormat f = new SimpleDateFormat(pattern, he ? new Locale("he") : Locale.ENGLISH);
        f.setTimeZone(tz);
        return f.format(new Date((long) ms));
    }

    private String hm(double ms) { return time(ms, "HH:mm"); }

    private int days(double ms) {
        Calendar a = Calendar.getInstance(tz), b = Calendar.getInstance(tz);
        a.setTimeInMillis(now);
        b.setTimeInMillis((long) ms);
        for (Calendar c : new Calendar[] {a, b}) { c.set(Calendar.HOUR_OF_DAY, 12); c.set(Calendar.MINUTE, 0); }
        return (int) Math.round((b.getTimeInMillis() - a.getTimeInMillis()) / (double) DAY);
    }

    private String day(double ms) {
        int n = days(ms);
        return n == 0 ? t("היום", "today") : n == 1 ? t("מחר", "tomorrow") : time(ms, n < 7 ? "EEEE" : he ? "d.M" : "d MMM");
    }

    private static String cap(String s) { return s.substring(0, 1).toUpperCase(Locale.ENGLISH) + s.substring(1); }

    private void empty(String s) {
        double z = 15;
        List<String> l = wrap(s, w - 24, z, false, 5);
        while (z > 8 && l.size() * z * 1.27 > h - 8) { z--; l = wrap(s, w - 24, z, false, z > 8 ? 5 : (int) ((h - 6) / 10)); }
        double y = h / 2 - (l.size() - 1) * z * .635 + z / 3;
        for (String q : l) { mid(q, w / 2, y, z, false, DIM); y += z * 1.27; }
        spoken = s;
    }

    private void title(String s) { say(cut(s, w - 32 - e, 13, true), 16, 25, 13, true, DIM); }

    /** A picture given as [file] or [file, x, y, size]. */
    private void pic(Object o, double x, double y, double pw, double ph, double r) {
        List<Object> l = Json.list(o);
        if (l.isEmpty()) return;
        int s = l.size() > 3 ? (int) Json.at(o, 3) : 0;
        if (s == 0) { p.image(Json.str(l.get(0)), 0, 0, 0, 0, x, y, pw, ph, r, 0); return; }
        double k = s / Math.max(pw, ph), cw = pw * k, ch = ph * k;
        p.image(Json.str(l.get(0)), (int) (Json.at(o, 1) + (s - cw) / 2), (int) (Json.at(o, 2) + (s - ch) / 2), (int) cw, (int) ch, x, y, pw, ph, r, 0);
    }

    // ---------- weather ----------

    private static String icon(int code, boolean day) {
        return code <= 1 ? day ? "sun" : "moon" : code == 2 ? day ? "part" : "partn" : code == 3 ? "cloud" : code <= 48 ? "fog" : code >= 95 ? "storm" : code >= 71 && code <= 77 || code == 85 || code == 86 ? "snow" : "rain";
    }

    private void icon(int code, boolean day, double x, double y, double s, int color) { p.image("img/w/" + icon(code, day) + ".png", 0, 0, 0, 0, x, y, s, s, 0, color); }

    private String words(int c) {
        String[][] a = {{"בהיר", "Clear"}, {"בהיר ברובו", "Mostly clear"}, {"מעונן חלקית", "Partly cloudy"}, {"מעונן", "Overcast"}};
        String[] s = c >= 0 && c < 4 ? a[c] : c <= 48 ? new String[] {"ערפל", "Fog"} : c <= 57 ? new String[] {"טפטוף", "Drizzle"} : c == 61 || c == 80 ? new String[] {"גשם קל", "Light rain"}
            : c == 65 || c == 82 ? new String[] {"גשם חזק", "Heavy rain"} : c <= 67 || c == 81 ? new String[] {"גשם", "Rain"} : c >= 95 ? new String[] {"סופת רעמים", "Thunderstorm"} : new String[] {"שלג", "Snow"};
        return s[he ? 0 : 1];
    }

    private String deg(double c) { return Double.isNaN(c) ? "–" : Math.round(imperial ? c * 1.8 + 32 : c) + "°"; }

    /** True when it can be used: not older than a day. */
    private boolean forecastOk() { return now - Json.num(wx.get("got"), 0) < DAY && !Json.list(Json.map(wx.get("hourly")).get("time")).isEmpty(); }

    private boolean rainOk() { return "ok".equals(rain.get("state")) && now - Json.num(rain.get("at"), 0) < 45 * 60000L; }

    /** One line about rain: from the radar when it is fresh, else from the hours ahead. */
    private String rainLine(boolean[] wet) {
        if (rainOk()) {
            String k = Json.str(rain.get("kind"));
            double a = Json.num(rain.get("start"), 0), b = Json.num(rain.get("stop"), 0);
            if (k.equals("raining") && (b == 0 || b > now)) { wet[0] = true; return b == 0 || b - now > 30 * 60000L ? t("יורד גשם", "Raining") : t("יורד גשם, עד ", "Raining until ") + hm(b); }
            if (k.equals("coming") && (b == 0 || b > now)) {
                wet[0] = true;
                if (a <= now) return t("גשם עכשיו", "Rain about now") + (b == 0 ? "" : t(", עד ", ", until ") + hm(b));
                return (Json.num(rain.get("p"), 0) >= .6 ? t("גשם ב-", "Rain at ") : t("אולי גשם ב-", "Maybe rain at ")) + hm(a) + (b == 0 || b - now > 45 * 60000L ? "" : t(", עד ", ", until ") + hm(b));
            }
        }
        Map<String, Object> H = Json.map(wx.get("hourly"));
        for (int i = 0; i < 48 && forecastOk(); i++) {
            double at = Json.at(H.get("time"), i) * 1000;
            if (Double.isNaN(at)) break;
            double pr = Json.at(H.get("precipitation_probability"), i + 1), top = pr; // the same rule as Wx.nextRain in the page
            if (at + HOUR < now || at <= now && rainOk() || !(pr >= 35)) continue;
            int e = i;
            for (int j = i + 1; j < 48 && j - e <= 3; j++) if (Json.at(H.get("precipitation_probability"), j + 1) >= 30) { e = j; top = Math.max(top, Json.at(H.get("precipitation_probability"), j + 1)); }
            String share = ", " + Math.round(pr) + "%";
            if (at < now + 90 * 60000L) { // sooner than the radar's reach: said as in the page, and never beside "no rain"
                soon = true;
                if (e - i >= 2) return t("ממטרים אפשריים, עד ", "Showers possible, up to ") + Math.round(top) + "%";
                return at <= now ? t("אולי גשם בשעה הקרובה", "Maybe rain within the hour") + share : t("אולי גשם סביב ", "Maybe rain around ") + hm(at) + share;
            }
            return t("הגשם הבא: ", "Next rain: ") + (days(at) == 0 ? "" : day(at) + " ") + hm(at) + share;
        }
        return forecastOk() ? t("לא צפוי גשם ביומיים הקרובים", "No rain expected for two days") : "";
    }

    private int hour() {
        Object T = Json.map(wx.get("hourly")).get("time");
        return (int) Math.floor((now / 1000.0 - Json.at(T, 0)) / 3600);
    }

    private void forecast() {
        link = "skyabove://view/weather";
        if (!forecastOk()) { empty(t("אין כרגע תחזית. היא תיטען כשיהיה אינטרנט", "No forecast now. It loads when there is internet")); return; }
        Map<String, Object> H = Json.map(wx.get("hourly")), C = Json.map(wx.get("current"));
        int i = hour();
        boolean fresh = now / 1000.0 - Json.num(C.get("time"), 0) < 5400;
        double T = fresh ? Json.num(C.get("temperature_2m"), Double.NaN) : Json.at(H.get("temperature_2m"), i);
        int code = (int) (fresh ? Json.num(C.get("weather_code"), 0) : Json.at(H.get("weather_code"), i));
        if (rainOk()) { boolean falls = "raining".equals(rain.get("kind")); if (!falls && code >= 51 && code <= 82) code = 3; else if (falls && code < 51) code = 61; } // what the radar sees now beats the models
        boolean[] wet = {false};
        String line = rainLine(wet), place = Json.str(d.get("place"));
        spoken = place + ". " + deg(T) + ", " + words(code) + ". " + line;
        if (w < 110 || w < 150 && h < 152) { // one or two cells
            double z = Math.max(18, Math.min(34, h - 42));
            icon(code, light(now), w / 2 - z / 2, h / 2 - z / 2 - 11, z, INK);
            mid(deg(T), w / 2, h / 2 + z / 2 + 9, 18, true, wet[0] ? BLUE : INK);
            return;
        }
        boolean low = h < 152;
        double is = low ? Math.min(46, h - 24) : w < 150 ? 34 : 48;
        icon(code, light(now), he ? 14 + e : w - 14 - e - is, low ? (h - is) / 2 : 12, is, INK);
        double ty = low ? h / 2 + 2 : 47, big = low ? 32 : 40, tw;
        say(deg(T), 16, ty, big, true, INK);
        tw = 16 + p.width(deg(T), big, true) + 10;
        double room = w - tw - is - 22 - e;
        if (room > 64) {
            say(cut(words(code), room, 17, true), tw, ty - (low ? 13 : 17), 17, true, INK);
            String when = place + ", " + hm(Json.num(wx.get("got"), now));
            say(cut(p.width(when, 13.5, false) <= room ? when : place, room, 13.5, false), tw, ty + (low ? 4 : 2), 13.5, false, DIM);
        }
        double lr = low ? w - is - 40 - e : w - 32, ls = fit(line, lr, 14.5, 13, wet[0]);
        say(brief(line, lr, ls, wet[0]), 16, low ? h / 2 + 24 : 74, ls, wet[0], wet[0] ? BLUE : DIM);
        if (low) return;
        int n = Math.max(3, (int) ((w - 16) / 54));
        double cw = (w - 20) / n, y = 90;
        boolean rows = h > 236; // room for the coming days
        double hh = rows ? 88 : h - y;
        for (int k = 0; k < n; k++) {
            int q = i + 1 + k * (n > 7 ? 1 : w > 300 ? 2 : 3);
            double cx = x(10 + cw * (k + .5)), at = Json.at(H.get("time"), q) * 1000, pr = Json.at(H.get("precipitation_probability"), q + 1);
            if (Double.isNaN(at)) break;
            mid(hm(at), cx, y + 13, 12.5, false, FAINT);
            icon((int) Json.at(H.get("weather_code"), q), light(at), cx - 12, y + 18, 24, ICON);
            mid(deg(Json.at(H.get("temperature_2m"), q)), cx, y + 58, 15.5, true, INK);
            if (hh > 72 && pr >= 10) mid(Math.round(pr) + "%", cx, y + 74, 12, true, BAR);
        }
        if (!rows) return;
        Map<String, Object> D = Json.map(wx.get("daily"));
        int dn = Math.max(1, Math.min(6, (int) ((h - 188) / 27)));
        double pitch = Math.min(36, (h - 188) / dn), ry = 182 + pitch / 2 + 6;
        for (int k = 1; k <= dn; k++, ry += pitch) {
            double at = Json.at(D.get("time"), k) * 1000 + 12 * HOUR;
            if (Double.isNaN(at)) break;
            say(cap(day(at)), 16, ry, 15, true, INK);
            icon((int) Json.at(D.get("weather_code"), k), true, x(w * .5) - 11, ry - 17, 22, ICON);
            double pr = Json.at(D.get("precipitation_probability_max"), k);
            if (pr >= 10) mid(Math.round(pr) + "%", x(w * .5 + 34), ry - 1, 12.5, true, BAR);
            sayEnd(deg(Json.at(D.get("temperature_2m_max"), k)) + "  " + deg(Json.at(D.get("temperature_2m_min"), k)), 16, ry, 15, false, DIM);
        }
    }

    private String shortDay(double ms) {
        Calendar c = Calendar.getInstance(tz);
        c.setTimeInMillis((long) ms);
        return he ? new String[] {"א׳", "ב׳", "ג׳", "ד׳", "ה׳", "ו׳", "שבת"}[c.get(Calendar.DAY_OF_WEEK) - 1] : time(ms, "EEE");
    }

    /** Today on top, the coming days under it: columns in a low widget, rows with the range of temperatures in a tall one. */
    private void days() {
        link = "skyabove://view/weather";
        if (!forecastOk()) { empty(t("אין כרגע תחזית. היא תיטען כשיהיה אינטרנט", "No forecast now. It loads when there is internet")); return; }
        Map<String, Object> H = Json.map(wx.get("hourly")), C = Json.map(wx.get("current")), D = Json.map(wx.get("daily"));
        int i = hour(), first = 0, all = Json.list(D.get("time")).size();
        while (first < all - 1 && days(Json.at(D.get("time"), first) * 1000 + 12 * HOUR) < 0) first++;
        boolean fresh = now / 1000.0 - Json.num(C.get("time"), 0) < 5400;
        double T = fresh ? Json.num(C.get("temperature_2m"), Double.NaN) : Json.at(H.get("temperature_2m"), i);
        int code = (int) (fresh ? Json.num(C.get("weather_code"), 0) : Json.at(H.get("weather_code"), i));
        if (rainOk()) { boolean falls = "raining".equals(rain.get("kind")); if (!falls && code >= 51 && code <= 82) code = 3; else if (falls && code < 51) code = 61; }
        boolean[] wet = {false};
        String line = rainLine(wet), range = t("היום ", "Today ") + deg(Json.at(D.get("temperature_2m_max"), first)) + " / " + deg(Json.at(D.get("temperature_2m_min"), first)), when = Json.str(d.get("place")) + ", " + hm(Json.num(wx.get("got"), now));
        StringBuilder say = new StringBuilder(when + ". " + deg(T) + ", " + words(code) + ". " + range + ". " + line + ". ");
        boolean head = h >= 130;
        double y = 8;
        if (head) {
            double is = 44, tw = 16 + p.width(deg(T), 38, true) + 10, room = w - tw - is - 22 - e;
            icon(code, light(now), he ? 14 + e : w - 14 - e - is, 12, is, INK);
            say(deg(T), 16, 46, 38, true, INK);
            if (room > 64) {
                double fs = fit(words(code), room, 16, 13, true);
                say(cut(words(code), room, fs, true), tw, 29, fs, true, INK);
                say(cut(range, room, 13.5, false), tw, 48, 13.5, false, DIM);
            }
            double ls = fit(line, w - 32, 14.5, 12.5, wet[0]);
            say(brief(line, w - 32, ls, wet[0]), 16, 70, ls, wet[0], wet[0] ? BLUE : DIM);
            y = 82;
        }
        boolean rows = h >= 215 && w >= 150;
        int left = all - first;
        if (rows) {
            int n = Math.max(1, Math.min(left, (int) ((h - y - 6) / 27)));
            double pitch = Math.min(38, (h - y - 8) / n), lo = 99, hi = -99, side = Math.min(170, w * .46), bw = side - 66;
            for (int k = 0; k < n; k++) { lo = Math.min(lo, Json.at(D.get("temperature_2m_min"), first + k)); hi = Math.max(hi, Json.at(D.get("temperature_2m_max"), first + k)); }
            for (int k = 0; k < n; k++) {
                double at = Json.at(D.get("time"), first + k) * 1000 + 12 * HOUR, ry = y + pitch * (k + .5) + 5, a = Json.at(D.get("temperature_2m_min"), first + k), b = Json.at(D.get("temperature_2m_max"), first + k), pr = Json.at(D.get("precipitation_probability_max"), first + k);
                String nm = days(at) < 2 ? cap(day(at)) : w < 260 ? shortDay(at) : time(at, "EEEE").replace("יום ", "");
                say(nm, 16, ry, 15, true, INK);
                double ix = 16 + (w < 260 ? 44 : 74);
                icon((int) Json.at(D.get("weather_code"), first + k), true, x(ix + 11) - 11, ry - 16, 22, ICON);
                if (pr >= 10 && ix + 64 < w - 16 - side) mid(Math.round(pr) + "%", x(ix + 42), ry - 1, 12.5, true, BAR);
                double L = he ? 16 : w - 16 - side; // read from left to right in both languages, like the page
                p.text(deg(a), L + 28, ry, 14, false, DIM, Pen.RIGHT);
                p.text(deg(b), L + side, ry, 14, true, INK, Pen.RIGHT);
                double u = bw / Math.max(1, hi - lo);
                p.box(L + 34, ry - 7, bw, 4, 2, DRY, DRY);
                p.box(L + 34 + (a - lo) * u, ry - 7, Math.max(4, (b - a) * u), 4, 2, BAR, BAR);
                say.append(nm).append(": ").append(words((int) Json.at(D.get("weather_code"), first + k))).append(", ").append(deg(b)).append(" / ").append(deg(a)).append(". ");
            }
        } else {
            int skip = head && h < 175 && left > 5 ? 1 : 0, n = Math.max(2, Math.min(left - skip, (int) ((w - 16) / 48)));
            double room = h - y, cw = (w - 16 - (head ? 0 : e)) / n, top = y + Math.max(0, (room - 78) / 2);
            boolean rain = room >= 72;
            if (!rain) top = y + Math.max(0, (room - 58) / 2);
            for (int k = 0; k < n; k++) {
                int q = first + skip + k;
                double at = Json.at(D.get("time"), q) * 1000 + 12 * HOUR, cx = x(8 + cw * (k + .5)), pr = Json.at(D.get("precipitation_probability_max"), q);
                String nm = days(at) == 0 ? t("היום", "Today") : shortDay(at), b = deg(Json.at(D.get("temperature_2m_max"), q)), a = deg(Json.at(D.get("temperature_2m_min"), q));
                boolean one = room >= 50;
                mid(nm, cx, top + 11, 12.5, true, days(at) == 0 ? INK : DIM);
                icon((int) Json.at(D.get("weather_code"), q), true, cx - 11, top + 14, one ? 22 : 18, ICON);
                double wa = p.width(b, 14, true), wb = p.width(a, 12.5, false), X = cx - (wa + wb + 3) / 2;
                if (one) { p.text(a, X, top + 51, 12.5, false, DIM, Pen.LEFT); p.text(b, X + wb + 3, top + 51, 14, true, INK, Pen.LEFT); }
                if (rain && pr >= 10) mid(Math.round(pr) + "%", cx, top + 67, 12, true, BAR);
                say.append(nm).append(": ").append(b).append(" / ").append(a).append(". ");
            }
        }
        spoken = say.toString();
    }

    private boolean light(double ms) {
        for (Object o : Json.list(d.get("sun"))) if (ms >= Json.at(o, 1) && ms < Json.at(o, 2)) return true;
        return false;
    }

    private void rain() {
        link = "skyabove://view/weather";
        boolean[] wet = {false};
        String s = rainLine(wet);
        if (s.isEmpty()) { empty(t("אין כרגע נתוני גשם", "No rain data right now")); return; }
        if (!wet[0] && rainOk() && !soon) s = t("אין גשם שמתקרב כרגע", "No rain on its way now");
        spoken = s;
        boolean low = h < 84;
        if (w < 150) {
            double a = Json.num(rain.get("start"), 0);
            p.image("img/w/" + (wet[0] ? "rain" : "part") + ".png", 0, 0, 0, 0, w / 2 - 13, h / 2 - 24, 26, 26, 0, wet[0] ? BLUE : DIM);
            mid(wet[0] ? a > now ? hm(a) : t("עכשיו", "now") : t("יבש", "dry"), w / 2, h / 2 + 18, 14, true, wet[0] ? BLUE : INK);
            return;
        }
        double is = low ? 26 : 30, size = fit(s, w - is - 42 - e, low ? 18 : 20, 14, true);
        p.image("img/w/" + (wet[0] ? "rain" : "part") + ".png", 0, 0, 0, 0, he ? w - 14 - is : 14, low ? h / 2 - is / 2 : 14, is, is, 0, wet[0] ? BLUE : DIM);
        say(brief(s, w - is - 38 - e, size, true), 14 + is + 9, low ? h / 2 + 6 : 36, size, true, wet[0] ? BLUE : INK);
        if (low) return;
        List<Object> b = Json.list(rain.get("bars"));
        double top = 54, bot = h - 27, bw = (w - 32) / 18;
        if (!rainOk() || b.size() < 18 || bot - top < 14) { say(cut(Json.str(d.get("place")), w - 32, 13, false), 16, h - 14, 13, false, FAINT); return; }
        for (int i = 0; i < 18; i++) {
            double pr = Json.at(b.get(i), 0), mm = Json.at(b.get(i), 1), u = pr < .15 ? 2 : (bot - top) * (.14 + Math.min(1, Math.log1p(mm) / Math.log1p(20)) * .86);
            int a = pr < .15 ? DRY : (int) (255 * Math.min(1, .25 + pr * .85)) << 24 | BAR & 0xffffff;
            p.box(16 + i * bw + 1, bot - u, bw - 2, u, Math.min(2.5, u / 2), a, a);
        }
        double at = Json.num(rain.get("at"), now);
        for (int i = 0; i <= 3; i++) p.text(hm(at + i * 30 * 60000L), 16 + i * (w - 32) / 3, h - 10, 12, false, FAINT, i == 0 ? Pen.LEFT : i == 3 ? Pen.RIGHT : Pen.CENTER);
    }

    // ---------- sky ----------

    private void tonight() {
        link = "skyabove://view/tonight";
        List<Object> N = null;
        double dark = 0;
        for (Object o : Json.list(d.get("night"))) { Map<String, Object> m = Json.map(o); if (Json.num(m.get("end"), 0) > now) { N = Json.list(m.get("l")); dark = Json.num(m.get("dark"), 0); break; } }
        if (N == null) { stale(); return; }
        if (h >= 80) title(t("הלילה בשמיים", "Tonight in the sky") + (dark > now && days(dark) == 0 ? t(", חושך מ-", ", dark from ") + hm(dark) : ""));
        double rh = 50, y = h < 80 ? 2 : 34;
        int n = Math.max(1, (int) ((h - y - 6) / rh)), k = 0;
        if (n == 1) rh = h - y - (h < 80 ? 2 : 8);
        StringBuilder all = new StringBuilder();
        for (Object o : N) {
            Map<String, Object> m = Json.map(o);
            if (k == n) break;
            if (Json.num(m.get("to"), 0) < now) continue;
            double cy = y + rh * k + rh / 2, im = Math.min(40, rh - 6);
            if (Json.list(m.get("im")).isEmpty()) { // a star: a point of light, not a photograph
                double sx = x(14 + im / 2);
                p.disc(sx, cy, 9, INK & 0xffffff | 0x22000000);
                p.disc(sx, cy, 5.5, INK & 0xffffff | 0x44000000);
                p.disc(sx, cy, 3, INK);
            } else pic(m.get("im"), he ? w - 14 - im : 14, cy - im / 2, im, im, 9);
            boolean up = Json.num(m.get("from"), 0) <= now;
            String when = up ? t("עכשיו", "now") : hm(Json.num(m.get("t"), now));
            double shift = h < 80 ? e : 0, ew = p.width(when, 16, true) + 26 + shift;
            String nm = Json.str(m.get("n")), sub = Json.str(m.get("s"));
            boolean thin = w < 230;
            double nr = thin ? w - im - 38 - shift : w - im - 26 - ew, ns = fit(nm, nr, 17, 14.5, true);
            say(cut(nm, nr, ns, true), 14 + im + 10, cy - 2, ns, true, INK);
            say(brief(thin ? when + ", " + sub : sub, w - im - 38 - shift, 13.5, false), 14 + im + 10, cy + 15, 13.5, false, thin && up ? BLUE : DIM);
            if (!thin) sayEnd(when, 16 + shift, cy - 2, 16, true, up ? BLUE : INK);
            all.append(nm).append(", ").append(when).append(", ").append(sub).append(". ");
            if (k == 0) link = "skyabove://object/" + Json.str(m.get("id"));
            k++;
        }
        if (n > 1) link = "skyabove://view/tonight";
        if (k == 0) { link = "skyabove://view/tonight"; empty(t("הלילה כבר נגמר. הרשימה הבאה תופיע בערב", "Tonight is over. The next list appears in the evening")); return; }
        spoken = all.toString();
    }

    private void stale() { empty(t("פתח את האפליקציה כדי לעדכן", "Open the app to update")); }

    private double[] moonAt(double ms) {
        List<Object> M = Json.list(d.get("moon"));
        for (int i = 0; i + 1 < M.size(); i++) {
            double a = Json.at(M.get(i), 0), b = Json.at(M.get(i + 1), 0);
            if (ms < a || ms >= b) continue;
            double k = (ms - a) / (b - a), r0 = Json.at(M.get(i), 3), dr = Json.at(M.get(i + 1), 3) - r0;
            if (dr < -180) dr += 360;
            double f = Json.at(M.get(i), 1);
            return new double[] {f + (Json.at(M.get(i + 1), 1) - f) * k, Json.at(M.get(i), 2), r0 + dr * k, Json.at(M.get(i), 4) + (Json.at(M.get(i + 1), 4) - Json.at(M.get(i), 4)) * k};
        }
        return null;
    }

    private void moonDisc(double cx, double cy, double r, double f, boolean wax) {
        p.image("img/b/Moon.webp", 0, 0, 0, 0, cx - r, cy - r, 2 * r, 2 * r, r, 0);
        int n = 48;
        double[] v = new double[(n + 1) * 4];
        double side = wax == Json.num(d.get("lat"), 32) >= 0 ? 1 : -1; // the lit side, seen from the northern half of the Earth
        for (int i = 0; i <= n; i++) {
            double a = Math.PI * (i / (double) n - .5), q = Math.cos(a) * (r + .6), y = Math.sin(a) * (r + .6);
            v[i * 2] = cx - side * q;
            v[i * 2 + 1] = cy + y;
            int j = 2 * n + 1 - i;
            v[j * 2] = cx + side * q * (1 - 2 * f);
            v[j * 2 + 1] = cy + y;
        }
        p.poly(v, 0xe60a0c10);
    }

    private void moon() {
        link = "skyabove://object/Moon";
        double[] m = moonAt(now);
        if (m == null) { stale(); return; }
        boolean wax = m[1] > .5;
        String pc = Math.round(m[0] * 100) + "%", nm = m[0] > .985 ? t("ירח מלא", "Full Moon") : m[0] < .015 ? t("מולד הירח", "New Moon") : wax ? t("מתמלא", "Waxing") : t("מתמעט", "Waning"), rs = "";
        for (Object o : Json.list(d.get("rs"))) if (Json.at(o, 0) > now) { rs = (Json.at(o, 1) > .5 ? t("זורח ", "Rises ") : t("שוקע ", "Sets ")) + (days(Json.at(o, 0)) == 0 ? "" : day(Json.at(o, 0)) + " ") + hm(Json.at(o, 0)); break; }
        spoken = t("הירח", "The Moon") + ", " + pc + ", " + nm + ". " + rs;
        boolean wide = w > h * 1.45;
        if (h < 72 && !wide) { moonDisc(w / 2, h / 2, Math.min(w, h) / 2 - 7, m[0], wax); return; }
        double r = wide ? (h - 24) / 2 : Math.min((w - 40) / 2, (h - 72) / 2);
        r = Math.max(14, r);
        double cx = wide ? (he ? 14 + e + r : w - 14 - e - r) : w / 2, cy = wide ? h / 2 : 14 + r;
        moonDisc(cx, cy, r, m[0], wax);
        if (wide) {
            double room = w - 2 * r - 44 - e;
            if (h < 82) {
                String one = w < 190 ? pc : pc + ", " + nm;
                say(cut(one, room, 15, true), 16, h / 2 - 1, 15, true, INK);
                say(cut(rs, room, 10, false), 16, h / 2 + 15, fit(rs, room, 12.5, 10, false), false, DIM);
                return;
            }
            say(pc, 16, h / 2 - 4, fit(pc, room, 34, 18, true), true, INK);
            say(cut(nm, room, 16, true), 16, h / 2 + 17, 16, true, INK);
            say(cut(rs, room, 13.5, false), 16, h / 2 + 36, 13.5, false, DIM);
            return;
        }
        String a = w < 110 ? pc : pc + ", " + nm;
        mid(cut(a, w - 16, 16, true), w / 2, h - 32, fit(a, w - 16, 17, 13, true), true, INK);
        mid(cut(rs, w - 16, 13, false), w / 2, h - 13, fit(rs, w - 16, 13.5, 11.5, false), false, DIM);
    }

    private void sky() {
        link = "skyabove://view/sky";
        List<Object> S = Json.list(d.get("stars"));
        if (S.isEmpty()) { stale(); return; }
        double R = Math.min(w, h) / 2 - 15, cx = w / 2, cy = h / 2, jd = now / 86400000.0 + 2440587.5 - 2451545, lst = 280.46061837 + 360.98564736629 * jd + Json.num(d.get("lon"), 0), la = Math.toRadians(Json.num(d.get("lat"), 32));
        double[] sun = null;
        for (Object o : Json.list(d.get("bodies"))) if ("Sun".equals(Json.map(o).get("id"))) sun = place(bodyAt(o), lst, la);
        double alt = sun == null ? -30 : sun[2];
        int top = alt > 0 ? 0xff2c5f93 : alt > -9 ? 0xff1b2c4a : 0xff0b1120, low = alt > 0 ? 0xff5f93bd : alt > -9 ? 0xff4a4660 : 0xff131b2c;
        p.box(cx - R, cy - R, 2 * R, 2 * R, R, top, low);
        double dim = alt > 0 ? 0 : alt > -9 ? .55 : 1;
        if (dim > 0) {
            int lc = (int) (70 * dim) << 24 | 0x9fc4ea;
            for (Object o : Json.list(d.get("lines"))) {
                double[] a = null;
                List<Object> l = Json.list(o);
                for (int i = 0; i + 1 < l.size(); i += 2) {
                    double[] b = place(new double[] {Json.at(o, i), Json.at(o, i + 1)}, lst, la);
                    if (a != null && a[2] > 0 && b[2] > 0) p.line(cx + a[0] * R, cy + a[1] * R, cx + b[0] * R, cy + b[1] * R, .8, lc);
                    a = b;
                }
            }
            for (int i = 0; i + 2 < S.size(); i += 3) {
                double m = Json.at(S, i + 2);
                if (m > 2.2 + dim * 2.6) continue;
                double[] b = place(new double[] {Json.at(S, i), Json.at(S, i + 1)}, lst, la);
                if (b[2] > 0) p.disc(cx + b[0] * R, cy + b[1] * R, Math.max(.45, 2.5 - m * .5) * Math.min(1.25, R / 105), 0xffffffff);
            }
        }
        StringBuilder all = new StringBuilder();
        List<double[]> used = new ArrayList<double[]>();
        for (Object o : Json.list(d.get("bodies"))) {
            Map<String, Object> b = Json.map(o);
            String id = Json.str(b.get("id"));
            double[] e = id.equals("Moon") ? null : bodyAt(o), m = id.equals("Moon") ? moonAt(now) : null;
            if (m != null) e = new double[] {m[2], m[3]};
            if (e == null) continue;
            double[] q = place(e, lst, la);
            if (q[2] < 1 || dim == 0 && !id.equals("Sun") && !id.equals("Moon")) continue;
            double X = cx + q[0] * R, Y = cy + q[1] * R;
            if (id.equals("Moon") && m != null) moonDisc(X, Y, 7, m[0], m[1] > .5);
            else p.disc(X, Y, id.equals("Sun") ? 7 : 3.4, id.equals("Sun") ? 0xffffd873 : id.equals("Mars") ? 0xffff9a6b : 0xffffe3ae);
            if (R > 60) label(Json.str(b.get("n")), X, Y + (id.equals("Moon") || id.equals("Sun") ? 20 : 16), 12, true, 0xffffe7c2, used);
            used.add(new double[] {X - 6, Y - 6, 12, 12});
            all.append(Json.str(b.get("n"))).append(", ");
        }
        if (R > 90 && dim > 0) for (Object o : Json.list(d.get("names"))) {
            double[] b = place(new double[] {Json.at(o, 1), Json.at(o, 2)}, lst, la);
            if (b[2] > 14) label(Json.str(Json.list(o).get(0)), cx + b[0] * R, cy + b[1] * R + 13, 11, false, 0xffb9c4d4, used);
        }
        p.ring(cx, cy, R, 1, 0x66ffffff);
        String[] c = he ? new String[] {"צפון", "מזרח", "דרום", "מערב"} : new String[] {"N", "E", "S", "W"};
        mid(c[0], cx, cy - R - 3, 11, true, DIM);
        mid(c[2], cx, cy + R + 12, 11, true, DIM);
        boolean out = w - 2 * R > 74; // else inside the circle. Seen from below: east is on the left
        for (int i = 1; i < 4; i += 2) {
            double q = p.width(c[i], 11, true), X = i == 1 ? cx - R + (out ? -4 - q : 5) : cx + R + (out ? 4 : -5 - q);
            boolean free = true;
            for (double[] u : used) if (X < u[0] + u[2] && X + q > u[0] && cy - 7 < u[1] + u[3] && cy + 7 > u[1]) free = false;
            if (free) p.text(mark(c[i]), X, cy + 4, 11, true, out ? DIM : 0xffadb3bd, Pen.LEFT);
        }
        spoken = t("השמיים עכשיו. מעל האופק: ", "The sky now. Up: ") + all;
    }

    /** A name inside the widget, and only where no other name stands. */
    private void label(String s, double x, double y, double size, boolean bold, int color, List<double[]> used) {
        double q = p.width(s, size, bold), X = Math.max(4 + q / 2, Math.min(w - 4 - q / 2, x));
        for (double[] u : used) if (X - q / 2 < u[0] + u[2] + 2 && X + q / 2 > u[0] - 2 && y - size < u[1] + u[3] && y + 3 > u[1]) return;
        used.add(new double[] {X - q / 2, y - size, q, size + 3});
        mid(s, X, y, size, bold, color);
    }

    private double[] bodyAt(Object o) {
        Map<String, Object> b = Json.map(o);
        List<Object> r = Json.list(b.get("r"));
        double k = (now - Json.num(d.get("t0"), 0)) / (double) DAY;
        int i = (int) Math.floor(k);
        if (i < 0 || (i + 1) * 2 + 1 >= r.size()) return null;
        k -= i;
        double a = Json.at(r, i * 2), da = Json.at(r, i * 2 + 2) - a;
        if (da < -180) da += 360;
        if (da > 180) da -= 360;
        return new double[] {a + da * k, Json.at(r, i * 2 + 1) + (Json.at(r, i * 2 + 3) - Json.at(r, i * 2 + 1)) * k};
    }

    /** Place on the dome, seen from below: x, y in units of its radius, and height in degrees. */
    private static double[] place(double[] e, double lst, double la) {
        if (e == null) return new double[] {0, 0, -90};
        double H = Math.toRadians(lst - e[0]), D = Math.toRadians(e[1]), s = Math.sin(la) * Math.sin(D) + Math.cos(la) * Math.cos(D) * Math.cos(H), alt = Math.asin(Math.max(-1, Math.min(1, s)));
        double n = Math.sin(D) * Math.cos(la) - Math.cos(D) * Math.sin(la) * Math.cos(H), ea = -Math.cos(D) * Math.sin(H), z = Math.hypot(n, ea), r = Math.tan((Math.PI / 2 - alt) / 2);
        return z < 1e-9 ? new double[] {0, 0, Math.toDegrees(alt)} : new double[] {-ea / z * r, -n / z * r, Math.toDegrees(alt)};
    }

    private void station() {
        link = "skyabove://view/station";
        for (Object o : Json.list(d.get("iss"))) {
            Map<String, Object> m = Json.map(o);
            double a = Json.num(m.get("t"), 0), b = Json.num(m.get("t1"), 0);
            if (b < now) continue;
            String when = a <= now ? t("עכשיו מעליך", "Overhead now") : cap(day(a)) + " " + hm(a), sub = Json.str(m.get("s"));
            boolean wide = w > 190, low = h < 84;
            double im = wide ? Math.min(h - 24, 76) : 0;
            if (wide) pic(m.get("im"), he ? 12 + e : w - 12 - e - im, (h - im) / 2, im, im, 14);
            double room = w - 30 - e - (wide ? im + 12 : 0), y = low ? h / 2 - 6 : 26;
            say(cut(t("תחנת החלל עוברת", "The space station passes"), room, 13.5, false), 16, y, 13.5, false, DIM);
            say(when, 16, y + 25, fit(when, room, 24, 15, true), true, a <= now ? BLUE : INK);
            if (!low) para(sub, 16, y + 45, room, 13.5, false, DIM, (int) ((h - y - 34) / 17.3));
            spoken = t("תחנת החלל: ", "Space station: ") + when + ". " + sub;
            return;
        }
        if (now - Json.num(d.get("at"), 0) > 4 * DAY || Json.list(d.get("iss")).isEmpty() && !Json.yes(d.get("issOk"))) stale();
        else empty(t("אין מעבר נראה של תחנת החלל בימים הקרובים", "No visible pass of the space station in the coming days"));
    }

    private void event() {
        link = "skyabove://view/events";
        List<Map<String, Object>> L = new ArrayList<Map<String, Object>>();
        for (Object o : Json.list(d.get("events"))) if (Json.num(Json.map(o).get("t"), 0) > now - 30 * 60000L) L.add(Json.map(o));
        if (L.isEmpty()) { stale(); return; }
        Map<String, Object> e = L.get(0);
        double at = Json.num(e.get("t"), 0);
        int n = days(at);
        String big = n <= 0 ? t("היום", "Today") : n == 1 ? t("מחר", "Tomorrow") : t("בעוד " + n + " ימים", "In " + n + " days"), nm = Json.str(e.get("n"));
        link = "skyabove://event/" + Json.str(e.get("id"));
        spoken = big + ": " + nm;
        if (h < 84) {
            say(cut(big, w - 32 - this.e, 13.5, true), 16, h / 2 - 7, 13.5, true, SIG);
            say(cut(nm, w - 32, 17, true), 16, h / 2 + 15, fit(nm, w - 32, 18, 14, true), true, INK);
            return;
        }
        title(t("האירוע הבא", "Next event"));
        double fs = fit(big, w - 32, 28, 18, true);
        say(big, 16, 56, fs, true, INK);
        int rows = h > 190 ? (int) ((h - 128) / 38) : 0;
        double y = para(nm, 16, 78, w - 32, 16.5, true, SIG, h < 128 ? 1 : 2);
        if (y < h - 6) say(date(at) + ", " + hm(at), 16, y - 2, 13.5, false, DIM);
        y += 26;
        for (int i = 1; i < L.size() && i <= rows && y < h - 22; i++, y += 38) {
            double q = Json.num(L.get(i).get("t"), 0);
            say(cut(Json.str(L.get(i).get("n")), w - 32, 15, true), 16, y, 15, true, INK);
            say(date(q) + ", " + hm(q), 16, y + 16, 13, false, FAINT);
        }
    }

    private String date(double ms) { return time(ms, he ? "d.M" : "d MMM"); }

    private void article(int turn, int style, int a0, int b0) {
        List<Object> A = Json.list(d.get("art"));
        if (A.isEmpty()) { p.box(0, 0, w, h, 24, a0, b0); stale(); return; }
        Map<String, Object> a = Json.map(A.get((int) Math.floorMod(now / (6 * HOUR) + turn, (long) A.size())));
        String nm = Json.str(a.get("n")), x = Json.str(a.get("x")), c = Json.str(a.get("c"));
        link = "skyabove://object/" + Json.str(a.get("id"));
        spoken = nm + ". " + x;
        boolean light = style == LIGHT;
        double size = 14.5, lh = size * 1.28;
        int max = Math.max(1, (int) ((h - 78) / lh)), n = wrap(x, w - 32, size, false, Math.min(max, light ? h > 210 ? 4 : 2 : h > 210 ? 6 : 4)).size();
        double top = h - 20 - (n - 1) * lh, sh = Math.min(h, h - top + 74);
        if (light) { // the picture above, the words on white under it
            double line = Math.max(24, top - 50);
            p.box(0, 0, w, h, 24, a0, a0);
            pic(a.get("im"), 0, 0, w, line + 24, 24);
            p.box(0, line, w, h - line, 24, a0, a0);
            p.box(0, line, w, Math.min(24, (h - line) / 2), 0, a0, a0);
            p.box(0, 0, w, Math.min(44, line), 24, 0x66000000, 0x00000000);
        } else {
            pic(a.get("im"), 0, 0, w, h, 24);
            p.box(0, 0, w, h, 24, 0x00000000, 0x33000000);
            p.box(0, h - sh, w, sh, 24, 0x00000000, 0xf5000000);
            p.box(0, h - sh * .62, w, sh * .62, 24, 0x00000000, 0xb0000000);
        }
        say(cut(nm, w - 32, 17, true), 16, top - 23, fit(nm, w - 32, 25, 17, true), true, INK);
        para(x, 16, top, w - 32, size, false, light ? DIM : 0xffdfe3e9, n);
        double bx = he ? 28 : w - 28; // the next-article button, matched by a touch area in the layout
        p.disc(bx, 28, 16, 0x99000000);
        double s = he ? -1 : 1;
        p.line(bx - 3 * s, 22, bx + 3 * s, 28, 2.2, 0xffffffff);
        p.line(bx + 3 * s, 28, bx - 3 * s, 34, 2.2, 0xffffffff);
        if (h > 130 && !c.isEmpty()) say(cut(c, w - 80, 11, false), 16, 24, 11, false, 0xffe4e8ee);
    }
}
