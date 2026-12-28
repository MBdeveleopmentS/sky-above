package app.sky.observatory;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.widget.Toast;

/** Live camera view, position and image picking for the page. Called on the UI thread. */
final class PageChrome extends WebChromeClient {
    static final int PICK = 41;
    private final MainActivity activity;
    private ValueCallback<Uri[]> picking;

    PageChrome(MainActivity a) { activity = a; }

    boolean picking() { return picking != null; }

    @Override public Bitmap getDefaultVideoPoster() { return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888); }

    @Override public void onPermissionRequest(final PermissionRequest r) {
        boolean video = false;
        for (String x : r.getResources()) video |= PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(x);
        Uri o = r.getOrigin();
        if (!video || o == null || !Pure.ownUrl(o.toString())) { r.deny(); return; }
        activity.withPermissions(new String[] {Manifest.permission.CAMERA}, new Runnable() {
            @Override public void run() {
                try {
                    if (activity.has(Manifest.permission.CAMERA)) r.grant(new String[] {PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                    else r.deny();
                } catch (RuntimeException ignored) { /* the page gave up meanwhile */ }
            }
        });
    }

    @Override public void onGeolocationPermissionsShowPrompt(final String origin, final GeolocationPermissions.Callback cb) {
        if (!Pure.ownUrl(origin)) { cb.invoke(origin, false, false); return; }
        activity.withPermissions(Locator.PERMS, new Runnable() {
            @Override public void run() {
                cb.invoke(origin, activity.has(Locator.PERMS[0]) || activity.has(Locator.PERMS[1]), false);
            }
        });
    }

    @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
        if (picking != null) picking.onReceiveValue(null);
        picking = cb;
        Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE);
        String[] types = p.getAcceptTypes();
        java.util.ArrayList<String> mimes = new java.util.ArrayList<String>();
        boolean any = false; // file providers often report .json or .tle as octet-stream, which a strict filter greys out
        if (types != null) for (String t : types) {
            t = t == null ? "" : t.trim();
            if (t.startsWith(".")) t = Pure.mime(t);
            if (t.indexOf('/') <= 0) continue;
            if (!t.startsWith("image/") && !t.startsWith("video/") && !t.startsWith("audio/")) any = true;
            else if (!mimes.contains(t)) mimes.add(t);
        }
        if (any) mimes.clear();
        i.setType(mimes.size() == 1 ? mimes.get(0) : "*/*");
        if (mimes.size() > 1) i.putExtra(Intent.EXTRA_MIME_TYPES, mimes.toArray(new String[0]));
        if (p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        try {
            activity.startActivityForResult(i, PICK);
        } catch (ActivityNotFoundException e) {
            picked(null);
            Toast.makeText(activity, Msg.get(activity, R.string.no_app), Toast.LENGTH_LONG).show();
        }
        return true;
    }

    /** The page's input stays blocked until it gets an answer, so null counts as "cancelled". */
    void picked(Intent data) {
        ValueCallback<Uri[]> cb = picking;
        picking = null;
        if (cb == null) return;
        Uri[] r = null;
        ClipData clip = data == null ? null : data.getClipData();
        if (clip != null && clip.getItemCount() > 0) {
            r = new Uri[clip.getItemCount()];
            for (int i = 0; i < r.length; i++) r[i] = clip.getItemAt(i).getUri();
        } else if (data != null && data.getData() != null) {
            r = new Uri[] {data.getData()};
        }
        try { cb.onReceiveValue(r); } catch (RuntimeException ignored) { /* the page is gone */ }
    }
}
