package app.sky.observatory;

/** The Google Play version: Play updates it, so nothing happens here. */
final class Updates {
    Updates(MainActivity a, Emitter out) {}
    void onStart() {}
    void onStop() {}
    void check(boolean byUser) {}
    void install() {}
    void download() {}
    void later() {}
    void config(boolean auto, boolean wifi) {}
    void destroy() {}
    String state() { return Pure.json(Pure.map("on", false, "repo", Channel.REPO, "play", true)); }
}
