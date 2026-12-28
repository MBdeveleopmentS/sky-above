package app.sky.observatory;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.widget.RemoteViews;
import java.util.Arrays;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** Home screen widgets. Each kind is a class of its own, as Android lists them; Faces draws them all as one picture. */
public abstract class Widgets extends AppWidgetProvider {
    public static final class Forecast extends Widgets {}

    public static final class Rain extends Widgets {}

    public static final class Tonight extends Widgets {}

    public static final class Moon extends Widgets {}

    public static final class Sky extends Widgets {}

    public static final class Article extends Widgets {}

    public static final class Station extends Widgets {}

    public static final class Event extends Widgets {}

    public static final class Days extends Widgets {}

    private static final String NEXT = "app.sky.observatory.NEXT_ARTICLE", FRESH = "app.sky.observatory.FRESH";
    private static final String[] WEATHER = {"forecast", "days", "rain"};
    /** Widgets whose button shows something other than its arrow just now: id, state. */
    private static final Map<Integer, Integer> BUTTON = new ConcurrentHashMap<Integer, Integer>();
    /** In the order of Faces.KINDS. */
    private static final Class<?>[] CLASSES = {Forecast.class, Rain.class, Tonight.class, Moon.class, Sky.class, Article.class, Station.class, Event.class, Days.class};

    private static ComponentName name(Context c, String kind) { return new ComponentName(c, CLASSES[Arrays.asList(Faces.KINDS).indexOf(kind)]); }

    private static int[] ids(Context c, String kind) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        int[] l = m == null ? null : m.getAppWidgetIds(name(c, kind));
        return l == null ? new int[0] : l;
    }

    static boolean any(Context c, String... kinds) {
        for (String k : kinds) if (ids(c, k).length > 0) return true;
        return false;
    }

    // ---- what Android asks for ----

    @Override public void onReceive(Context c, Intent i) {
        if (i != null && NEXT.equals(i.getAction())) {
            int id = i.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, 0);
            SharedPreferences p = prefs(c);
            p.edit().putInt("turn" + id, p.getInt("turn" + id, 0) + 1).apply();
            later(c, false);
            return;
        }
        if (i != null && FRESH.equals(i.getAction())) { fresh(c, i.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, 0)); return; }
        super.onReceive(c, i);
    }

    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { later(c, true); }

    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { later(c, false); }

    @Override public void onDeleted(Context c, int[] ids) {
        SharedPreferences.Editor e = prefs(c).edit();
        for (int id : ids) e.remove("turn" + id).remove("bg" + id);
        e.apply();
    }

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("widgets", Context.MODE_PRIVATE); }

    /** Draws from what is kept, off the main thread; then a job brings fresh data when there is a network. */
    private void later(Context c, final boolean refresh) {
        final Context app = c.getApplicationContext();
        final BroadcastReceiver.PendingResult done = goAsync();
        final String kind = kind();
        new Thread("sky-widget") {
            @Override public void run() {
                try {
                    redraw(app, kind);
                    if (refresh) Refresh.soon(app);
                } finally {
                    if (done != null) done.finish();
                }
            }
        }.start();
    }

    /** The button: shows at once that it was pressed, brings the forecast and the radar whatever their age, and draws every widget. */
    private void fresh(Context c, final int id) {
        final Context app = c.getApplicationContext();
        if (BUTTON.containsKey(id)) return;
        BUTTON.put(id, Faces.BUSY);
        final BroadcastReceiver.PendingResult done = goAsync();
        final String kind = kind();
        new Thread("sky-widget") {
            @Override public void run() {
                try {
                    redraw(app, kind);
                    boolean ok = !Arrays.asList(WEATHER).contains(kind) || Refresh.now(app, 60000L);
                    BUTTON.put(id, ok ? Faces.DONE : Faces.LOST);
                    redraw(app);
                    Thread.sleep(2200);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                } finally {
                    BUTTON.remove(id);
                    redraw(app, kind);
                    if (done != null) done.finish();
                }
            }
        }.start();
    }

    /** The app was opened or left: the widgets follow at once. */
    static void follow(Context c) {
        final Context app = c.getApplicationContext();
        new Thread("sky-widget") {
            @Override public void run() {
                redraw(app);
                Refresh.soon(app);
            }
        }.start();
    }

    // ---- background: dark, light, glass or as the phone; one for all, and each widget may have its own ----

    static final String[] LOOKS = {"dark", "light", "glass", "auto"};

    static void setLook(Context c, String look, int id) {
        if (!Arrays.asList(LOOKS).contains(look) && !(id != 0 && "".equals(look))) return;
        prefs(c).edit().putString(id == 0 ? "bg" : "bg" + id, look).commit();
    }

    static String look(Context c, int id) { return prefs(c).getString(id == 0 ? "bg" : "bg" + id, id == 0 ? "dark" : ""); }

    private static int style(Context c, int id) {
        String l = id == 0 ? "" : look(c, id);
        if (l.isEmpty()) l = look(c, 0);
        boolean night = (c.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        return l.equals("light") || l.equals("auto") && !night ? Faces.LIGHT : l.equals("glass") ? Faces.GLASS : Faces.DARK;
    }

    private String kind() { return Faces.KINDS[Arrays.<Object>asList((Object[]) CLASSES).indexOf(getClass())]; }

    // ---- drawing ----

    /** All kinds when none is named. */
    static synchronized void redraw(Context c, String... kinds) {
        if (kinds.length == 0) kinds = Faces.KINDS;
        if (!any(c, kinds)) return;
        Map<String, Object> d = Kept.read(c, Kept.DATA), wx = Kept.read(c, Kept.WEATHER), rain = Kept.read(c, Kept.RAIN);
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (String k : kinds) for (int id : ids(c, k)) {
            try {
                m.updateAppWidget(id, views(c, m, k, id, d, wx, rain));
            } catch (RuntimeException e) {
                Log.w("Sky", "widget " + k, e);
            } catch (OutOfMemoryError e) {
                Log.w("Sky", "widget " + k + ": memory");
            }
        }
    }

    private static RemoteViews views(Context c, AppWidgetManager m, String kind, int id, Map<String, Object> d, Map<String, Object> wx, Map<String, Object> rain) {
        Bundle o = m.getAppWidgetOptions(id);
        boolean land = c.getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        int w = o.getInt(land ? AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH : AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH), h = o.getInt(land ? AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT : AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
        if (w <= 0 || h <= 0) { w = 300; h = 150; }
        w = Math.max(56, Math.min(800, w));
        h = Math.max(48, Math.min(800, h));
        Drawn b = draw(c, kind, w, h, c.getResources().getDisplayMetrics().density, d, wx, rain, prefs(c).getInt("turn" + id, 0), style(c, id), BUTTON.containsKey(id) ? BUTTON.get(id) : Faces.REST);
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
        v.setImageViewBitmap(R.id.face, b.picture);
        v.setContentDescription(R.id.face, b.face.spoken);
        String link = Pure.safeLink(b.face.link);
        Intent open = new Intent(c, MainActivity.class).setAction(link == null ? Intent.ACTION_MAIN : Intent.ACTION_VIEW).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (link != null) open.setData(Uri.parse(link));
        v.setOnClickPendingIntent(R.id.face, PendingIntent.getActivity(c, 100000 + id, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        double z = Faces.shrink(kind, w, h);
        boolean he = !"en".equals(d.get("lang")), next = kind.equals("article"), article = !d.isEmpty() && (next || Faces.hasButton(kind, w * z, h * z)); // a button in the corner
        v.setViewVisibility(R.id.next_left, article && he ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.next_right, article && !he ? View.VISIBLE : View.GONE);
        if (article) {
            Intent n = new Intent(c, CLASSES[Arrays.asList(Faces.KINDS).indexOf(kind)]).setAction(next ? NEXT : FRESH).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
            PendingIntent p = PendingIntent.getBroadcast(c, id, n, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            int b1 = he ? R.id.next_left : R.id.next_right;
            v.setOnClickPendingIntent(b1, p);
            v.setContentDescription(b1, next ? he ? "לכתבה הבאה" : "Next article" : he ? "עדכן" : "Refresh");
        }
        return v;
    }

    static final class Drawn {
        Bitmap picture;
        Faces face;
    }

    /** w and h in dp. A very large widget is drawn a little coarser, to stay within what Android passes on. */
    /** As the settings page shows it: the background chosen for all. */
    static Drawn preview(Context c, String kind, int w, int h, float density) {
        return draw(c, kind, w, h, density, Kept.read(c, Kept.DATA), Kept.read(c, Kept.WEATHER), Kept.read(c, Kept.RAIN), 0, style(c, 0), Faces.REST);
    }

    private static Drawn draw(Context c, String kind, int w, int h, float density, Map<String, Object> d, Map<String, Object> wx, Map<String, Object> rain, int turn, int style, int button) {
        float k = (float) Math.min(density, Math.sqrt(1700000.0 / (w * h)));
        Drawn o = new Drawn();
        o.picture = Bitmap.createBitmap(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)), Bitmap.Config.ARGB_8888);
        double z = Faces.shrink(kind, w, h);
        o.face = Faces.draw(kind, new CanvasPen(c.getAssets(), o.picture, (float) (k / z)), w * z, h * z, d, wx, rain, System.currentTimeMillis(), turn, style, button);
        return o;
    }

    /** Asks the home screen to add one; false when it does not take widgets this way. */
    static boolean pin(Context c, String kind) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        return m != null && Arrays.asList(Faces.KINDS).contains(kind) && m.isRequestPinAppWidgetSupported() && m.requestPinAppWidget(name(c, kind), null, null);
    }
}
