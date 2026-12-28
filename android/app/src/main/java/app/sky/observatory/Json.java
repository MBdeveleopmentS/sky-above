package app.sky.observatory;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Reads JSON into maps, lists, strings, doubles, booleans and null. No Android here, so the widgets can be tried on a plain JVM. */
final class Json {
    private final String s;
    private int p;

    private Json(String s) { this.s = s; }

    /** Null for anything that is not one complete value. */
    static Object parse(String s) {
        if (s == null) return null;
        Json j = new Json(s);
        try {
            Object o = j.value(0);
            j.space();
            return j.p == s.length() ? o : null;
        } catch (RuntimeException e) {
            return null;
        }
    }

    @SuppressWarnings("unchecked")
    static Map<String, Object> map(Object o) { return o instanceof Map ? (Map<String, Object>) o : new LinkedHashMap<String, Object>(); }

    @SuppressWarnings("unchecked")
    static List<Object> list(Object o) { return o instanceof List ? (List<Object>) o : new ArrayList<Object>(); }

    static double num(Object o, double or) { return o instanceof Double ? (Double) o : or; }

    static String str(Object o) { return o instanceof String ? (String) o : ""; }

    static boolean yes(Object o) { return Boolean.TRUE.equals(o); }

    /** Element i of a list of numbers, NaN when there is none. */
    static double at(Object list, int i) {
        List<Object> l = list(list);
        return i >= 0 && i < l.size() ? num(l.get(i), Double.NaN) : Double.NaN;
    }

    private void space() { while (p < s.length() && " \t\r\n".indexOf(s.charAt(p)) >= 0) p++; }

    private void need(String t) {
        if (!s.startsWith(t, p)) throw new IllegalArgumentException();
        p += t.length();
    }

    private Object value(int depth) {
        if (depth > 40) throw new IllegalArgumentException();
        space();
        char c = s.charAt(p);
        if (c == '{') {
            Map<String, Object> m = new LinkedHashMap<String, Object>();
            p++;
            space();
            if (s.charAt(p) == '}') { p++; return m; }
            while (true) {
                space();
                String k = string();
                space();
                need(":");
                m.put(k, value(depth + 1));
                space();
                if (s.charAt(p) == ',') { p++; continue; }
                need("}");
                return m;
            }
        }
        if (c == '[') {
            List<Object> l = new ArrayList<Object>();
            p++;
            space();
            if (s.charAt(p) == ']') { p++; return l; }
            while (true) {
                l.add(value(depth + 1));
                space();
                if (s.charAt(p) == ',') { p++; continue; }
                need("]");
                return l;
            }
        }
        if (c == '"') return string();
        if (c == 't') { need("true"); return true; }
        if (c == 'f') { need("false"); return false; }
        if (c == 'n') { need("null"); return null; }
        int a = p;
        while (p < s.length() && "+-0123456789.eE".indexOf(s.charAt(p)) >= 0) p++;
        return Double.valueOf(s.substring(a, p));
    }

    private String string() {
        need("\"");
        StringBuilder b = new StringBuilder();
        while (true) {
            char c = s.charAt(p++);
            if (c == '"') return b.toString();
            if (c != '\\') { b.append(c); continue; }
            c = s.charAt(p++);
            int i = "bfnrt".indexOf(c);
            if (c == 'u') { b.append((char) Integer.parseInt(s.substring(p, p + 4), 16)); p += 4; }
            else b.append(i >= 0 ? "\b\f\n\r\t".charAt(i) : c);
        }
    }
}
