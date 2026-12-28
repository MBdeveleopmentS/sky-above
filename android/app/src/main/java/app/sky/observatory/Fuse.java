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
    }
}
