package app.sky.observatory;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/** Helpers with no Android dependency, so that they can be tested on a plain JVM. */
final class Pure {
    static final String ORIGIN = "https://sky.app";
    private static final String[] HOSTS = {
        "api.open-meteo.com", "celestrak.org", "ssd-api.jpl.nasa.gov",
        "services.swpc.noaa.gov", "overpass-api.de", "en.wikipedia.org", "he.wikipedia.org",
        "images-api.nasa.gov", "api.rainviewer.com", "tilecache.rainviewer.com"
    };

    private Pure() {}

    // ---- origin and hosts ----

    static boolean ownUrl(String url) {
        return url != null && (url.equals(ORIGIN) || url.startsWith(ORIGIN + "/"));
    }

    /** Exact-prefix match, so no URL parser disagreement can smuggle in another host. */
    static boolean hostAllowed(String url) {
        if (url == null || url.length() > 8000) return false;
        for (int i = 0; i < url.length(); i++) {
            char c = url.charAt(i);
            if (c <= 0x20 || c >= 0x7f || c == '\\') return false;
        }
        for (String h : HOSTS) {
            String p = "https://" + h;
            if (!url.startsWith(p)) continue;
            String rest = url.substring(p.length());
            if (rest.startsWith(":443")) rest = rest.substring(4);
            if (rest.isEmpty() || rest.charAt(0) == '/' || rest.charAt(0) == '?') return true;
        }
        return false;
    }

    /** Accepts skyabove://object|event|view/<something>; returns null for anything else. */
    static String safeLink(String s) {
        if (s == null || s.length() > 400) return null;
        String rest = null;
        String[] kinds = {"object", "event", "view"};
        for (String k : kinds) {
            String p = "skyabove://" + k + "/";
            if (s.startsWith(p)) rest = s.substring(p.length());
        }
        if (rest == null || rest.isEmpty()) return null;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c <= 0x20 || c == 0x7f || c == '"' || c == '<' || c == '>' || c == '\\') return null;
        }
        return s;
    }

    // ---- paths ----

    /** Turns the still-encoded path of a request into a path under www/, or null when it must be refused. */
    static String assetPath(String encodedPath) {
        String p = decode(encodedPath == null ? "" : encodedPath);
        if (p == null) return null;
        while (p.startsWith("/")) p = p.substring(1);
        if (p.isEmpty()) return "index.html";
        for (int i = 0; i < p.length(); i++) {
            char c = p.charAt(i);
            if (c < 0x20 || c == '\\' || c == 0x7f) return null;
        }
        for (String seg : p.split("/", -1)) {
            if (seg.isEmpty() || seg.startsWith(".")) return null;
        }
        return p;
    }

    /** Strict percent decoding: null on a malformed escape or invalid UTF-8. */
    static String decode(String s) {
        ByteArrayOutputStream out = new ByteArrayOutputStream(s.length());
        byte[] b = s.getBytes(StandardCharsets.UTF_8);
        for (int i = 0; i < b.length; i++) {
            if (b[i] != '%') { out.write(b[i]); continue; }
            if (i + 2 >= b.length) return null;
            int hi = Character.digit((char) b[i + 1], 16), lo = Character.digit((char) b[i + 2], 16);
            if (hi < 0 || lo < 0) return null;
            out.write(hi * 16 + lo);
            i += 2;
        }
        try {
            return StandardCharsets.UTF_8.newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT)
                .decode(ByteBuffer.wrap(out.toByteArray())).toString();
        } catch (java.nio.charset.CharacterCodingException e) {
            return null;
        }
    }

    /** A captured photo's own file name, given as a name or as its https://sky.app/files/ address. */
    static String photoName(String s) {
        if (s == null) return null;
        String prefix = ORIGIN + "/files/";
        if (s.startsWith(prefix)) s = s.substring(prefix.length());
        if (s.isEmpty() || s.length() > 120 || s.charAt(0) == '.') return null;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            boolean ok = c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9'
                || c == '.' || c == '_' || c == '-';
            if (!ok) return null;
        }
        return s;
    }

    /** Makes any title usable as a file name; Hebrew stays, and so does the extension of a long name. */
    static String exportName(String s) {
        StringBuilder b = new StringBuilder();
        for (int i = 0; s != null && i < s.length(); i++) {
            char c = s.charAt(i);
            boolean bad = c < 0x20 || c == 0x7f || "/\\:*?\"<>|".indexOf(c) >= 0
                || Character.isSurrogate(c) || Character.getType(c) == Character.FORMAT;
            b.append(bad ? '_' : c);
        }
        int from = 0;
        while (from < b.length() && (b.charAt(from) == '.' || b.charAt(from) == ' ')) from++;
        String r = b.substring(from).trim();
        if (r.length() > 100) {
            int dot = r.lastIndexOf('.');
            String ext = dot >= r.length() - 10 ? r.substring(dot) : "";
            r = r.substring(0, 100 - ext.length()) + ext;
            r = r.trim();
        }
        return r.isEmpty() ? "export" : r;
    }

    static String mime(String path) {
        int dot = path.lastIndexOf('.');
        String e = dot < 0 ? "" : path.substring(dot + 1).toLowerCase(Locale.ROOT);
        switch (e) {
            case "html": return "text/html";
            case "js": case "mjs": return "text/javascript";
            case "css": return "text/css";
            case "json": case "map": return "application/json";
            case "txt": case "tle": return "text/plain";
            case "csv": return "text/csv";
            case "svg": return "image/svg+xml";
            case "jpg": case "jpeg": return "image/jpeg";
            case "png": return "image/png";
            case "webp": return "image/webp";
            case "avif": return "image/avif";
            case "gif": return "image/gif";
            case "ico": return "image/x-icon";
            case "dng": return "image/x-adobe-dng";
            case "woff2": return "font/woff2";
            case "woff": return "font/woff";
            case "ttf": return "font/ttf";
            case "otf": return "font/otf";
            case "wasm": return "application/wasm";
            case "mp3": return "audio/mpeg";
            case "mp4": return "video/mp4";
            case "webmanifest": return "application/manifest+json";
            default: return "application/octet-stream";
        }
    }

    static boolean isText(String mime) {
        return mime.startsWith("text/") || mime.endsWith("json") || mime.endsWith("+xml");
    }

    // ---- JSON ----

    static Map<String, Object> map(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        for (int i = 0; i + 1 < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    /** JSON that is also safe as a JavaScript literal and inside HTML. NaN and infinities become null. */
    static String json(Object o) {
        StringBuilder b = new StringBuilder();
        write(b, o);
        return b.toString();
    }

    private static void write(StringBuilder b, Object o) {
        if (o == null) {
            b.append("null");
        } else if (o instanceof Boolean) {
            b.append(o);
        } else if (o instanceof Number) {
            double d = ((Number) o).doubleValue();
            if (Double.isNaN(d) || Double.isInfinite(d)) b.append("null");
            else b.append(o);
        } else if (o instanceof Map) {
            b.append('{');
            boolean first = true;
            for (Map.Entry<?, ?> e : ((Map<?, ?>) o).entrySet()) {
                if (!first) b.append(',');
                first = false;
                quote(b, String.valueOf(e.getKey()));
                b.append(':');
                write(b, e.getValue());
            }
            b.append('}');
        } else if (o instanceof Iterable) {
            b.append('[');
            Iterator<?> it = ((Iterable<?>) o).iterator();
            while (it.hasNext()) {
                write(b, it.next());
                if (it.hasNext()) b.append(',');
            }
            b.append(']');
        } else if (o instanceof float[]) {
            float[] a = (float[]) o;
            b.append('[');
            for (int i = 0; i < a.length; i++) {
                if (i > 0) b.append(',');
                write(b, a[i]);
            }
            b.append(']');
        } else {
            quote(b, String.valueOf(o));
        }
    }

    private static final char[] HEX = "0123456789abcdef".toCharArray();

    private static void quote(StringBuilder b, String s) {
        b.ensureCapacity(b.length() + s.length() + 2);
        b.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            boolean pairHi = Character.isHighSurrogate(c) && i + 1 < s.length() && Character.isLowSurrogate(s.charAt(i + 1));
            boolean pairLo = Character.isLowSurrogate(c) && i > 0 && Character.isHighSurrogate(s.charAt(i - 1));
            if (c == '"' || c == '\\') b.append('\\').append(c);
            else if (c == '\n') b.append("\\n");
            else if (c == '\r') b.append("\\r");
            else if (c == '\t') b.append("\\t");
            else if (c < 0x20 || c == 0x7f || c == '<' || c == '>' || c == '&' || c == '\'' || c == 0x2028 || c == 0x2029
                || Character.isSurrogate(c) && !pairHi && !pairLo) {
                b.append("\\u").append(HEX[c >> 12]).append(HEX[(c >> 8) & 15]).append(HEX[(c >> 4) & 15]).append(HEX[c & 15]);
            } else b.append(c);
        }
        b.append('"');
    }

    /** The statement that hands an event to the page; harmless before the page defines its handler. */
    static String script(String event, String json) {
        return "window.__native&&window.__native(" + json(event) + "," + json + ")";
    }

    // ---- alarms ----

    /**
     * Inexact alarms may run late by up to 3/4 of their lead time, so a far alert is approached by
     * halving: each wake-up re-arms closer to the target.
     */
    static long nextWake(long now, long at) {
        long lead = at - now;
        return lead > 10 * 60000L ? now + lead / 2 : Math.max(at, now);
    }
}
