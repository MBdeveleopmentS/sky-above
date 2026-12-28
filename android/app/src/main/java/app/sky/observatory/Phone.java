package app.sky.observatory;

import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.BatteryManager;
import android.os.Debug;
import android.os.PowerManager;
import android.provider.Settings;
import java.util.Locale;
import java.util.Map;

/** Battery, heat, memory and accessibility settings. Unknown values are null. */
final class Phone {
    private Phone() {}

    static String info(Context c) {
        Map<String, Object> m = Pure.map("batteryPct", null, "charging", null, "powerSave", null, "thermal", null);
        try {
            Intent b = c.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            if (b != null) {
                int level = b.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), scale = b.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
                if (level >= 0 && scale > 0) m.put("batteryPct", Math.round(100f * level / scale));
                m.put("charging", b.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0);
            }
        } catch (RuntimeException ignored) { /* stays null */ }
        PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            m.put("powerSave", pm.isPowerSaveMode());
            try {
                m.put("thermal", PowerManager.class.getMethod("getCurrentThermalStatus").invoke(pm)); // API 29, 0 none .. 6 shutdown
            } catch (Exception ignored) { /* stays null */ }
        }
        ActivityManager am = (ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE);
        m.put("memClassMb", am == null ? null : am.getMemoryClass());
        Runtime r = Runtime.getRuntime();
        m.put("usedMb", (r.totalMemory() - r.freeMemory() + Debug.getNativeHeapAllocatedSize()) >> 20); // this process, without the WebView renderer
        m.put("reduceMotion", Settings.Global.getFloat(c.getContentResolver(), Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f);
        m.put("fontScale", c.getResources().getConfiguration().fontScale);
        m.put("locale", Locale.getDefault().toLanguageTag());
        return Pure.json(m);
    }
}
