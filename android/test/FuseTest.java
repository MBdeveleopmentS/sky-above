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
            for (String k : new String[] {"precipitation", "temperature_2m", "wet", "nm", "precipitation_probability", "weather_code"}) {
                List<Object> want = Json.list(x.get(k));
                for (int i = 0; i < want.size(); i++) {
                    n++;
                    double p = Json.at(want, i), q = Json.at(h.get(k), i);
                    if (Double.isNaN(p) != Double.isNaN(q) || Math.abs(p - q) > 1e-9) { bad++; if (bad < 6) System.out.println("FAIL " + k + " " + i + " want " + p + " got " + q); }
                }
            }
            for (String k : new String[] {"precipitation_probability_max", "weather_code"}) for (int i = 0; i < 3; i++) {
                n++;
                double p = Json.at(Json.map(Json.map(c.get("x")).get("daily")).get(k), i), q = Json.at(Json.map(w.get("daily")).get(k), i);
                if (Math.abs(p - q) > 1e-9) { bad++; System.out.println("FAIL day " + k + " " + i + " want " + p + " got " + q); }
            }
            n++;
            if (Json.num(Json.map(w.get("current")).get("weather_code"), -1) != Json.num(Json.map(Json.map(c.get("x")).get("current")).get("weather_code"), -2)) { bad++; System.out.println("FAIL current"); }
            Map<String, Object> again = Json.map(Json.parse(Pure.json(w))); // what is kept in the file
            n++;
            if (!Json.list(Json.map(again.get("hourly")).get("precipitation")).equals(Json.list(h.get("precipitation")))) { bad++; System.out.println("FAIL file"); }
        }
        System.out.println("FuseTest: " + n + " checks, " + bad + " failed");
        if (bad > 0) System.exit(1);
    }
}
