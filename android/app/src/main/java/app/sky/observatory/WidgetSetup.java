package app.sky.observatory;

import android.app.Activity;
import android.app.AlertDialog;
import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.os.Bundle;
import java.util.Arrays;

/** The settings of one widget, from a long press on it (Android 12 and up): its own background. */
public final class WidgetSetup extends Activity {
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        final int id = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        setResult(RESULT_CANCELED);
        if (id == AppWidgetManager.INVALID_APPWIDGET_ID) { finish(); return; }
        final String[] keys = {"", "dark", "light", "glass", "auto"};
        String[] names = {Msg.get(this, R.string.look_same), Msg.get(this, R.string.look_dark), Msg.get(this, R.string.look_light), Msg.get(this, R.string.look_glass), Msg.get(this, R.string.look_auto)};
        new AlertDialog.Builder(this).setTitle(Msg.get(this, R.string.look_title))
            .setSingleChoiceItems(names, Math.max(0, Arrays.asList(keys).indexOf(Widgets.look(this, id))), new DialogInterface.OnClickListener() {
                @Override public void onClick(DialogInterface d, int which) {
                    final Context app = getApplicationContext();
                    Widgets.setLook(app, keys[which], id);
                    Widgets.follow(app);
                    setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id));
                    d.dismiss();
                }
            })
            .setOnDismissListener(new DialogInterface.OnDismissListener() { @Override public void onDismiss(DialogInterface d) { finish(); } })
            .show();
    }
}
