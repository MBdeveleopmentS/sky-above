package app.sky.observatory;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import java.util.Locale;

/** Native text in the language chosen in the app, or the phone's language until one is chosen. */
final class Msg {
    private Msg() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("app", Context.MODE_PRIVATE);
    }

    static void setLang(Context c, String lang) {
        if ("he".equals(lang) || "en".equals(lang)) prefs(c).edit().putString("lang", lang).apply();
    }

    static String get(Context c, int id) {
        String lang = prefs(c).getString("lang", null);
        if (lang == null) return c.getString(id);
        Configuration conf = new Configuration(c.getResources().getConfiguration());
        conf.setLocale(new Locale(lang));
        return c.createConfigurationContext(conf).getResources().getString(id);
    }
}
