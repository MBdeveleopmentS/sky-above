package app.sky.observatory;

/** What a widget is drawn with, in dp. CanvasPen draws on Android; the tests draw the same widgets on a plain JVM. */
interface Pen {
    int LEFT = -1, CENTER = 0, RIGHT = 1;

    void box(double x, double y, double w, double h, double r, int top, int bottom);

    void line(double x1, double y1, double x2, double y2, double w, int color);

    void disc(double x, double y, double r, int color);

    void ring(double x, double y, double r, double w, int color);

    void poly(double[] xy, int color);

    /** y is the baseline. */
    void text(String s, double x, double y, double size, boolean bold, int color, int align);

    double width(String s, double size, boolean bold);

    /** Part sx, sy, sw, sh of a packaged picture (sw 0: all of it) into a rounded box; tint 0 keeps its colours. */
    void image(String file, int sx, int sy, int sw, int sh, double x, double y, double w, double h, double r, int tint);
}
