package app.sky.observatory;

import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;

/** The updater's download, without Android. With "net" as an argument it also downloads a small public release from GitHub. */
public final class FetchTest {
    private static int n, failed;

    private static void ok(String name, boolean c) {
        n++;
        if (!c) { failed++; System.out.println("FAIL " + name); }
    }

    private static final Fetch.Progress NONE = new Fetch.Progress() { @Override public void at(long d, long a) {} };

    private static String error(String url, File f, long size, String sha) {
        try { Fetch.file(url, f, size, sha, NONE); return ""; } catch (IOException e) { return String.valueOf(e.getMessage()); }
    }

    public static void main(String[] a) throws Exception {
        String r = "me/sky", raw = "https://raw.githubusercontent.com/me/sky/";
        ok("release", Fetch.fromProject("https://github.com/me/sky/releases/download/v4/a.apk", r));
        ok("raw", Fetch.fromProject(raw + "updates/a.apk", r));
        for (String u : new String[] {"http://github.com/me/sky/releases/download/v4/a.apk", "https://github.com/me/sky2/releases/download/v4/a.apk", "https://github.com/me/sky/raw/a.apk",
            "https://github.com.evil.org/me/sky/releases/download/a", "https://github.com@evil.org/me/sky/releases/download/a", raw + "../../other/x/a.apk", raw + "%2e%2e/a.apk", raw + "a.apk?x", raw + "a b", raw + "a\\b",
            "https://raw.githubusercontent.com/me/skyline/a.apk", "https://objects.githubusercontent.com/me/sky/a.apk", "", null}) ok("refused " + u, !Fetch.fromProject(u, r));
        ok("host", Fetch.allowed("https://release-assets.githubusercontent.com/x") && !Fetch.allowed("https://release-assets.githubusercontent.com.evil.org/x") && !Fetch.allowed("https://api.github.com/x"));
        if (a.length > 0) {
            // an old, unchanging release file; the redirect to GitHub's storage host is part of what is tested
            String url = a[0], sha = a[2];
            long size = Long.parseLong(a[1]);
            File f = File.createTempFile("sky", ".part");
            f.delete();
            ok("download", error(url, f, size, sha).isEmpty() && f.length() == size);
            try (RandomAccessFile x = new RandomAccessFile(f, "rw")) { x.setLength(size / 3); }
            final long[] first = {-1};
            Fetch.file(url, f, size, sha, new Fetch.Progress() { @Override public void at(long d, long all) { if (first[0] < 0) first[0] = d; } });
            ok("goes on where it stopped", first[0] > size / 3 && f.length() == size);
            try (RandomAccessFile x = new RandomAccessFile(f, "rw")) { x.setLength(size / 2); x.seek(10); x.write(x.read() ^ 1); }
            ok("damaged part", error(url, f, size, sha).equals("checksum") && !f.exists());
            ok("wrong checksum", error(url, f, size, "00" + sha.substring(2)).equals("checksum") && !f.exists());
            ok("longer than announced", error(url, f, size - 5, sha).equals("longer than announced"));
            f.delete();
            ok("shorter than announced", error(url, f, size + 5, sha).equals("incomplete"));
            f.delete();
            ok("missing file", error(url + "x", f, size, sha).equals("status 404"));
            ok("text", Fetch.text("https://raw.githubusercontent.com/github/gitignore/main/Android.gitignore").contains("gradle"));
        }
        System.out.println(n + " checks, " + failed + " failed");
        if (failed > 0) System.exit(1);
    }
}
