package app.sky.observatory;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/** Photos, exports and shares. Everything except the paths runs on a worker thread. */
final class Files {
    private static final String ALBUM = "Sky Above";
    static final int PRE_SCOPED_MAX = 28;

    private Files() {}

    static File photos(Context c) { return mk(new File(c.getFilesDir(), "photos")); }

    static File shared(Context c) { return mk(new File(c.getCacheDir(), "share")); }

    private static File mk(File d) {
        d.mkdirs();
        return d;
    }

    static File photo(Context c, String nameOrUrl) {
        String n = Pure.photoName(nameOrUrl);
        return n == null ? null : new File(photos(c), n);
    }

    /** Photos go to Pictures/, everything else to Download/. Below Android 10 this needs the storage permission. */
    static void publish(Context c, InputStream in, String name, String mime, boolean gallery) throws IOException {
        String dir = gallery ? Environment.DIRECTORY_PICTURES : Environment.DIRECTORY_DOWNLOADS;
        if (Build.VERSION.SDK_INT <= PRE_SCOPED_MAX) {
            File folder = new File(Environment.getExternalStoragePublicDirectory(dir), ALBUM);
            if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("no folder");
            File f = free(folder, name);
            copy(in, new FileOutputStream(f));
            MediaScannerConnection.scanFile(c, new String[] {f.getPath()}, new String[] {mime}, null);
            return;
        }
        ContentResolver cr = c.getContentResolver();
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        v.put("relative_path", dir + "/" + ALBUM);
        v.put("is_pending", 1);
        Uri base = Uri.parse(gallery ? "content://media/external/images/media" : "content://media/external/downloads");
        Uri u = cr.insert(base, v);
        if (u == null) throw new IOException("no entry");
        boolean ok = false;
        try {
            OutputStream o = cr.openOutputStream(u);
            if (o == null) throw new IOException("no stream");
            copy(in, o);
            v.clear();
            v.put("is_pending", 0);
            cr.update(u, v, null, null);
            ok = true;
        } finally {
            if (!ok) cr.delete(u, null, null);
        }
    }

    private static File free(File dir, String name) {
        File f = new File(dir, name);
        int dot = name.lastIndexOf('.');
        String a = dot > 0 ? name.substring(0, dot) : name, b = dot > 0 ? name.substring(dot) : "";
        for (int i = 2; f.exists(); i++) f = new File(dir, a + " (" + i + ")" + b);
        return f;
    }

    static InputStream fromBase64(String s) {
        return new ByteArrayInputStream(Base64.decode(s, Base64.DEFAULT));
    }

    static InputStream open(File f) throws IOException { return new FileInputStream(f); }

    /** Writes the file into the private share folder and returns its content address. */
    static Uri stage(Context c, InputStream in, String name) throws IOException {
        File dir = shared(c);
        File[] old = dir.listFiles();
        long dayAgo = System.currentTimeMillis() - 86400000L;
        if (old != null) for (File f : old) if (f.lastModified() < dayAgo) f.delete();
        copy(in, new FileOutputStream(new File(dir, name)));
        return new Uri.Builder().scheme("content").authority(c.getPackageName() + ".share").appendPath(name).build();
    }

    /** Opens Android's own share sheet. u, text and title may each be null; the user chooses where it goes. */
    static void share(Activity a, Uri u, String mime, String text, String title) {
        Intent i = new Intent(Intent.ACTION_SEND).setType(mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        if (u != null) {
            i.putExtra(Intent.EXTRA_STREAM, u);
            i.setClipData(ClipData.newRawUri(title, u)); // carries the read grant, and the preview on Android 10 and later
        }
        if (text != null) i.putExtra(Intent.EXTRA_TEXT, text);
        if (title != null) i.putExtra(Intent.EXTRA_TITLE, title);
        a.startActivity(Intent.createChooser(i, null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
    }

    static void copy(InputStream in, OutputStream out) throws IOException {
        try {
            try {
                byte[] buf = new byte[65536];
                for (int n; (n = in.read(buf)) >= 0; ) out.write(buf, 0, n);
            } finally {
                out.close();
            }
        } finally {
            in.close();
        }
    }
}
