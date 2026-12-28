package app.sky.observatory;

import android.annotation.TargetApi;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

/**
 * "Back" on Android 13 and up. Apps that target Android 16 no longer get onBackPressed. While the gate is closed the page
 * handles "back"; while it is open Android does, with its own preview of leaving the app. A class of its own, so older versions never load it.
 */
@TargetApi(33)
final class BackGate implements OnBackInvokedCallback {
    private final MainActivity a;
    private boolean on;

    BackGate(MainActivity a) { this.a = a; }

    void set(boolean want) {
        if (want == on) return;
        on = want;
        OnBackInvokedDispatcher d = a.getOnBackInvokedDispatcher();
        if (want) d.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this);
        else d.unregisterOnBackInvokedCallback(this);
    }

    @Override public void onBackInvoked() { a.back(); }
}
