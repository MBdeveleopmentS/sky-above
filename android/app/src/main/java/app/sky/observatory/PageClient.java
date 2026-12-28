package app.sky.observatory;

import android.content.res.AssetManager;
import android.graphics.Bitmap;
import android.net.Uri;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/** Serves the packaged web app at https://sky.app/ and keeps every other site out of this WebView. */
final class PageClient extends WebViewClient {
    /** Only packaged scripts run, and no foreign frame can load: the native bridge is visible to every frame. */
    private static final String CSP = "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; "
        + "frame-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'";

    private final MainActivity activity;
    private final AssetManager assets;

    PageClient(MainActivity a) {
        activity = a;
        assets = a.getAssets();
    }

    /** API 24; newer than the jar this is compiled against, hence no annotation. */
    public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return away(r.getUrl()); }

    private boolean away(Uri u) {
        String s = u.toString();
        if (Pure.ownUrl(s)) return false;
        activity.openOutside(u);
        return true;
    }

    // Worker thread.
    @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
        Uri u = r.getUrl();
        if (!Pure.ownUrl(u.toString())) {
            String accept = null;
            for (Map.Entry<String, String> e : r.getRequestHeaders().entrySet()) {
                if ("accept".equalsIgnoreCase(e.getKey())) accept = e.getValue();
            }
            boolean page = r.isForMainFrame() || accept != null && accept.startsWith("text/html");
            return page ? error(403, "Forbidden") : null;
        }
        String method = r.getMethod();
        if (!"GET".equals(method) && !"HEAD".equals(method)) return error(405, "Method Not Allowed");
        String path = Pure.assetPath(u.getEncodedPath());
        if (path == null) return error(400, "Bad Request");
        try {
            InputStream in;
            Map<String, String> head = new HashMap<String, String>();
            if (path.startsWith("files/")) {
                File f = Files.photo(activity, path.substring(6));
                if (f == null || !f.isFile()) return error(404, "Not Found");
                in = new FileInputStream(f);
                head.put("Cache-Control", "private, max-age=86400");
            } else {
                in = assets.open("www/" + path, AssetManager.ACCESS_STREAMING);
                head.put("Cache-Control", "no-cache");
            }
            String mime = Pure.mime(path);
            if ("text/html".equals(mime)) head.put("Content-Security-Policy", CSP);
            head.put("X-Content-Type-Options", "nosniff");
            return new WebResourceResponse(mime, Pure.isText(mime) ? "utf-8" : null, 200, "OK", head, in);
        } catch (IOException e) {
            return error(404, "Not Found");
        }
    }

    private static WebResourceResponse error(int status, String reason) {
        Map<String, String> head = new HashMap<String, String>();
        head.put("Cache-Control", "no-store");
        return new WebResourceResponse("text/plain", "utf-8", status, reason, head, new ByteArrayInputStream(reason.getBytes()));
    }

    @Override public void onPageStarted(WebView v, String url, Bitmap icon) { activity.bridge.trusted = Pure.ownUrl(url); }

    @Override public void onPageFinished(WebView v, String url) { if (Pure.ownUrl(url)) activity.pageReady(); }

    /** API 26, so again no annotation. Without this the whole app dies together with the page's renderer. */
    public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
        activity.rendererGone();
        return true;
    }
}
