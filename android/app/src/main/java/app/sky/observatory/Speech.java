package app.sky.observatory;

import android.content.Context;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import java.util.Locale;

/** Reads text aloud with the phone's own speech engine. UI thread only. */
final class Speech implements TextToSpeech.OnInitListener {
    private final Context ctx;
    private final Emitter out;
    private TextToSpeech tts;
    private boolean ready, noEngine;
    private int serial;
    private String text, lang;
    private float rate;

    Speech(Context c, Emitter out) {
        ctx = c;
        this.out = out;
    }

    void speak(String text, String lang, double rate) {
        this.text = text == null ? "" : text;
        this.lang = lang;
        this.rate = rate > 0 ? (float) Math.max(0.3, Math.min(3, rate)) : 1;
        if (tts == null) {
            ready = false;
            noEngine = false;
            tts = new TextToSpeech(ctx, this);
            if (noEngine) tts = null; // onInit already failed inside the constructor
        } else if (ready) {
            say();
        }
    }

    @Override public void onInit(int status) {
        if (status != TextToSpeech.SUCCESS || tts == null) {
            noEngine = true;
            if (tts != null) tts.shutdown();
            tts = null; // so that a later call tries again, for example after installing an engine
            fail("none", R.string.tts_none);
            return;
        }
        ready = true;
        tts.setOnUtteranceProgressListener(progress);
        say();
    }

    private void say() {
        if (text == null) return; // stopped while the engine was starting
        int r = tts.setLanguage("en".equals(lang) ? Locale.US : new Locale("he", "IL"));
        if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) { fail("lang", R.string.tts_lang); return; }
        tts.setSpeechRate(rate);
        int max = Math.max(200, TextToSpeech.getMaxSpeechInputLength() - 100), mode = TextToSpeech.QUEUE_FLUSH;
        String rest = text.trim();
        serial++;
        while (true) {
            int cut = rest.length();
            if (cut > max) {
                cut = rest.lastIndexOf(' ', max);
                if (cut <= 0) cut = max;
            }
            boolean last = cut == rest.length();
            if (tts.speak(rest.substring(0, cut), mode, (Bundle) null, serial + (last ? "/end" : "/part")) != TextToSpeech.SUCCESS) {
                fail("failed", R.string.tts_failed);
                return;
            }
            if (last) break;
            rest = rest.substring(cut).trim();
            mode = TextToSpeech.QUEUE_ADD;
        }
        out.emit("tts", "ok", true, "state", "start");
    }

    private final UtteranceProgressListener progress = new UtteranceProgressListener() {
        @Override public void onStart(String id) {}
        @Override public void onDone(String id) { if (id != null && id.endsWith("/end")) out.emit("tts", "ok", true, "state", "done"); }
        @Override public void onError(String id) { fail("failed", R.string.tts_failed); }
    };

    private void fail(String code, int msg) {
        out.emit("tts", "ok", false, "state", "error", "error", code, "message", Msg.get(ctx, msg));
    }

    void stop() {
        text = null;
        if (tts != null && ready) tts.stop();
    }

    void destroy() {
        stop();
        if (tts != null) tts.shutdown();
        tts = null;
    }
}
