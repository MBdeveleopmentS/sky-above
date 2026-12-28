package app.sky.observatory;

import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.List;
import java.util.Map;

/** Fuse.java against fuse() in screens.js. Run with android/test/run.sh */
public final class FuseTest {
    public static void main(String[] a) throws Exception {
        int n = 0, bad = 0;
        for (Object o : Json.list(Json.parse(new String(Files.readAllBytes(Paths.get(a[0])), "UTF-8")))) {
            Map<String, Object> c = Json.map(o), w = Json.map(c.get("w")), h = Json.map(w.get("hourly")), x = Json.map(Json.map(c.get("x")).get("hourly"));
            Fuse.apply(w, Json.map(c.get("m")));
            for (String k : new String[] {"precipitation", "temperature_2m", "wet", "nm"}) {
                List<Object> want = Json.list(x.get(k));
                for (int i = 0; i < want.size(); i++) {
                    n++;
                    double p = Json.at(want, i), q = Json.at(h.get(k), i);
                    if (Double.isNaN(p) != Double.isNaN(q) || Math.abs(p - q) > 1e-9) { bad++; if (bad < 6) System.out.println("FAIL " + k + " " + i + " want " + p + " got " + q); }
                }
            }
            Map<String, Object> again = Json.map(Json.parse(Pure.json(w))); // what is kept in the file
            n++;
            if (!Json.list(Json.map(again.get("hourly")).get("precipitation")).equals(Json.list(h.get("precipitation")))) { bad++; System.out.println("FAIL file"); }
        }
        System.out.println("FuseTest: " + n + " checks, " + bad + " failed");
        if (bad > 0) System.exit(1);
    }
}
