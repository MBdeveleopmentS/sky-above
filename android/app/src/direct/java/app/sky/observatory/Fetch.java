package app.sky.observatory;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;
import javax.net.ssl.HttpsURLConnection;

/** Reads the update list and the new version from GitHub. HTTPS and GitHub's own hosts only. No Android here, so a plain JVM can test it. */
final class Fetch {
    private static final String[] HOSTS = {"github.com", "raw.githubusercontent.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"};

    interface Progress { void at(long done, long all) throws IOException; }

    private Fetch() {}

    static boolean allowed(String url) {
        if (url == null || url.length() > 4000) return false;
        for (int i = 0; i < url.length(); i++) if (url.charAt(i) <= 0x20 || url.charAt(i) >= 0x7f || url.charAt(i) == '\\') return false;
        for (String h : HOSTS) if (url.startsWith("https://" + h + "/")) return true;
        return false;
    }

    /** The package must come from the same project that the list came from. */
    static boolean fromProject(String url, String repo) {
        return allowed(url) && !url.contains("..") && !url.contains("%") && !url.contains("?") && !url.contains("#")
            && (url.startsWith("https://github.com/" + repo + "/releases/download/") || url.startsWith("https://raw.githubusercontent.com/" + repo + "/"));
    }

    private static HttpsURLConnection open(String url, long from) throws IOException {
        for (int hop = 0; hop < 5; hop++) {
            if (!allowed(url)) throw new IOException("address not allowed");
            HttpsURLConnection c = (HttpsURLConnection) new URL(url).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15000);
            c.setReadTimeout(30000);
            c.setUseCaches(false);
            c.setRequestProperty("User-Agent", "SkyAbove-Updater");
            c.setRequestProperty("Accept-Encoding", "identity");
            if (from > 0) c.setRequestProperty("Range", "bytes=" + from + "-");
            int s = c.getResponseCode();
            if (s == 200 || s == 206) return c;
            String to = c.getHeaderField("Location");
            c.disconnect();
            if (s < 300 || s > 399 || to == null) throw new IOException("status " + s);
            url = new URL(new URL(url), to).toString();
        }
        throw new IOException("too many redirects");
    }

    static String text(String url) throws IOException {
        HttpsURLConnection c = open(url, 0);
        try (InputStream in = c.getInputStream()) {
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            for (int n; (n = in.read(buf)) >= 0; ) {
                b.write(buf, 0, n);
                if (b.size() > 65536) throw new IOException("list too large");
            }
            return b.toString("UTF-8");
        } finally {
            c.disconnect();
        }
    }

    /** Downloads into part, going on from where an earlier try stopped, and checks size and SHA-256. A file that fails the check is deleted. */
    static void file(String url, File part, long size, String sha, Progress p) throws IOException {
        long have = part.length();
        if (have > size) { delete(part); have = 0; }
        if (have < size) {
            HttpsURLConnection c = open(url, have);
            try (InputStream in = c.getInputStream()) {
                boolean more = have > 0 && c.getResponseCode() == 206 && String.valueOf(c.getHeaderField("Content-Range")).startsWith("bytes " + have + "-");
                if (!more) have = 0;
                try (OutputStream out = new FileOutputStream(part, more)) {
                    byte[] buf = new byte[65536];
                    for (int n; (n = in.read(buf)) >= 0; ) {
                        have += n;
                        if (have > size) throw new IOException("longer than announced");
                        out.write(buf, 0, n);
                        p.at(have, size);
                    }
                }
            } finally {
                c.disconnect();
            }
        }
        if (part.length() != size) {
            if (part.length() > size) delete(part);
            throw new IOException("incomplete");
        }
        if (!sha256(part).equals(sha.toLowerCase(Locale.ROOT))) { delete(part); throw new IOException("checksum"); }
    }

    static String sha256(File f) throws IOException {
        try (InputStream in = new FileInputStream(f)) {
            MessageDigest d = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[65536];
            for (int n; (n = in.read(buf)) >= 0; ) d.update(buf, 0, n);
            StringBuilder s = new StringBuilder();
            for (byte b : d.digest()) s.append(String.format(Locale.ROOT, "%02x", b));
            return s.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IOException(e);
        }
    }

    private static void delete(File f) throws IOException {
        if (f.exists() && !f.delete()) throw new IOException("cannot delete");
    }
}
