package app.sky.observatory;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

/** The forecast as the page shows it: the middle value of several models (fuse in screens.js). No Android here; android/test compares the two. */
final class Fuse {
    private Fuse() {}

    /** Changes w. m: the answer with the models, or an empty map. */
    static void apply(Map<String, Object> w, Map<String, Object> m) {
        Map<String, Object> h = Json.map(w.get("hourly")), H = Json.map(m.get("hourly"));
        if (Json.list(H.get("time")).isEmpty() || Json.list(h.get("time")).isEmpty()) return;
        int off = (int) Math.round((Json.at(H.get("time"), 0) - Json.at(h.get("time"), 0)) / 3600);
        for (String k : new String[] {"precipitation", "temperature_2m"}) {
            List<Object> own = Json.list(h.get(k)), out = new ArrayList<Object>(), wet = new ArrayList<Object>(), nm = new ArrayList<Object>();
            if (own.isEmpty()) continue;
            for (int i = 0; i < own.size(); i++) {
                double[] a = new double[H.size() + 1];
                int n = 0, rain = 0;
                double v = Json.at(own, i);
                if (!Double.isNaN(v)) a[n++] = v;
                for (Map.Entry<String, Object> e : H.entrySet()) {
                    double q = e.getKey().startsWith(k + "_") ? Json.at(e.getValue(), i - off) : Double.NaN;
                    if (!Double.isNaN(q)) a[n++] = q;
                }
                Arrays.sort(a, 0, n);
                for (int j = 0; j < n; j++) if (a[j] >= .2) rain++;
                wet.add((double) rain);
                nm.add((double) n);
                out.add(n == 0 ? null : (Object) new BigDecimal(n % 2 == 1 ? a[n / 2] : (a[n / 2 - 1] + a[n / 2]) / 2).setScale(1, RoundingMode.HALF_UP).doubleValue());
            }
            h.put(k, out);
            if (k.equals("precipitation")) { h.put("wet", wet); h.put("nm", nm); }
        }
        chance(w, H, off);
    }

    private static double[] at(Map<String, Object> H, int i) {
        int n = 0, c = 0;
        double s = 0;
        for (Map.Entry<String, Object> e : H.entrySet()) {
            double v = e.getKey().startsWith("precipitation_") ? Json.at(e.getValue(), i) : Double.NaN;
            if (Double.isNaN(v)) continue;
            n++;
            s += Math.sqrt(Math.min(6, Math.max(0, v)));
            if (v >= .1) c++;
        }
        return n < 3 ? null : new double[] {s / n, (double) c / n};
    }

    private static double sig(double z) { return 1 / (1 + Math.exp(-z)); }
    private static double five(double p) { return Math.floor(p * 20 + .5) * 5; }

    /** A picture of rain only where rain is likely enough. */
    private static double code(double c, double p) {
        boolean rainy = c >= 51 && c <= 99;
        return Double.isNaN(p) || Double.isNaN(c) ? c : p < 30 && rainy ? 3 : p >= 50 && !rainy ? 80 : c;
    }
    private static Object box(double v) { return Double.isNaN(v) ? null : (Object) v; }

    /** rainChance() in screens.js: the chance per hour, matched to what weather stations really reported. */
    private static void chance(Map<String, Object> w, Map<String, Object> H, int off) {
        Map<String, Object> h = Json.map(w.get("hourly")), D = Json.map(w.get("daily")), C = Json.map(w.get("current"));
        double la = Json.num(w.get("latitude"), Double.NaN), lo = Json.num(w.get("longitude"), Double.NaN);
        boolean east = la >= 28 && la <= 39.5 && lo >= 19 && lo <= 40;
        double[] W = east ? new double[] {-4.46, .28, .91, .74, 3} : new double[] {-3.55, .53, 3.47, -1.36, 4.52}, V = east ? new double[] {.63, 3.16, -.33} : new double[] {-.56, 3.57, .85};
        List<Object> pp = Json.list(h.get("precipitation_probability")), T = Json.list(h.get("time"));
        int models = 0;
        for (String k : H.keySet()) if (k.startsWith("precipitation_")) models++;
        if (pp.isEmpty() || !(east || Math.abs(la) >= 35) || models < 3) return;
        int n = pp.size();
        double[] P = new double[n + 1], q = new double[n + 1];
        Arrays.fill(P, Double.NaN);
        Arrays.fill(q, Double.NaN);
        List<Object> out = new ArrayList<Object>();
        for (int i = 0; i < n; i++) {
            double[] a = at(H, i - off), b = at(H, i - 1 - off), c = at(H, i + 1 - off);
            if (a != null) {
                if (b == null) b = a;
                if (c == null) c = a;
                P[i] = a[1] + b[1] + c[1] == 0 ? .01 : sig(W[0] + W[1] * a[0] + W[2] * a[1] + W[3] * (b[0] + c[0]) / 2 + W[4] * (b[1] + c[1]) / 2);
                q[i] = five(P[i]);
            }
            out.add(a == null ? pp.get(i) : (Object) q[i]);
        }
        h.put("precipitation_probability", out);
        List<Object> codes = Json.list(h.get("weather_code")), oc = new ArrayList<Object>();
        for (int i = 0; i < codes.size(); i++) oc.add(box(code(Json.at(codes, i), i + 1 < n ? q[i + 1] : Double.NaN)));
        if (!oc.isEmpty()) h.put("weather_code", oc);
        double now = Json.num(C.get("weather_code"), Double.NaN);
        if (!Double.isNaN(now)) {
            int i = (int) Math.floor((Json.num(C.get("time"), 0) - Json.at(T, 0)) / 3600) + 1;
            C.put("weather_code", code(now, i >= 0 && i < n ? q[i] : Double.NaN));
        }
        List<Object> dp = Json.list(D.get("precipitation_probability_max")), dc = Json.list(D.get("weather_code")), dt = Json.list(D.get("time")), np = new ArrayList<Object>(), nc = new ArrayList<Object>();
        if (dp.isEmpty()) return;
        for (int k = 0; k < dt.size(); k++) {
            double t = Json.at(dt, k), s = 0, m = 0;
            int c = 0;
            for (int i = 0; i < n; i++) { double x = Json.at(T, i); if (x > t && x <= t + 86400 && !Double.isNaN(P[i])) { c++; s += P[i]; m = Math.max(m, P[i]); } }
            double p = c < 12 ? Double.NaN : m <= .01 ? 0 : five(sig(V[0] + V[1] * Math.log(s + .05) + V[2] * m));
            np.add(Double.isNaN(p) ? k < dp.size() ? dp.get(k) : null : (Object) p);
            nc.add(box(code(Json.at(dc, k), p)));
        }
        D.put("precipitation_probability_max", np);
        if (!dc.isEmpty()) D.put("weather_code", nc);
    }
}
