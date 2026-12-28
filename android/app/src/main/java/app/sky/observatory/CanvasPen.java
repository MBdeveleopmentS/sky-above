package app.sky.observatory;

import android.content.res.AssetManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapRegionDecoder;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffColorFilter;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.util.Log;
import java.io.IOException;
import java.io.InputStream;

/** Pen on an Android bitmap. */
final class CanvasPen implements Pen {
    private static Typeface plain, heavy;
    private final AssetManager assets;
    private final Canvas c;
    private final float k;
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG | Paint.DITHER_FLAG);

    CanvasPen(AssetManager a, Bitmap b, float density) {
        assets = a;
        c = new Canvas(b);
        k = density;
        synchronized (CanvasPen.class) {
            if (plain == null) try {
                plain = Typeface.createFromAsset(a, "www/fonts/widget-400.ttf");
                heavy = Typeface.createFromAsset(a, "www/fonts/widget-700.ttf");
            } catch (RuntimeException e) {
                plain = Typeface.DEFAULT;
                heavy = Typeface.DEFAULT_BOLD;
            }
        }
    }

    private Paint fill(int color) {
        p.reset();
        p.setFlags(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG | Paint.DITHER_FLAG);
        p.setColor(color);
        return p;
    }

    private Paint stroke(int color, double w) {
        fill(color).setStyle(Paint.Style.STROKE);
        p.setStrokeWidth((float) (w * k));
        p.setStrokeCap(Paint.Cap.ROUND);
        return p;
    }

    private RectF rect(double x, double y, double w, double h) { return new RectF((float) x * k, (float) y * k, (float) (x + w) * k, (float) (y + h) * k); }

    @Override public void box(double x, double y, double w, double h, double r, int top, int bottom) {
        fill(top);
        if (top != bottom) p.setShader(new LinearGradient(0, (float) y * k, 0, (float) (y + h) * k, top, bottom, Shader.TileMode.CLAMP));
        c.drawRoundRect(rect(x, y, w, h), (float) r * k, (float) r * k, p);
    }

    @Override public void line(double x1, double y1, double x2, double y2, double w, int color) { c.drawLine((float) x1 * k, (float) y1 * k, (float) x2 * k, (float) y2 * k, stroke(color, w)); }

    @Override public void disc(double x, double y, double r, int color) { c.drawCircle((float) x * k, (float) y * k, (float) r * k, fill(color)); }

    @Override public void ring(double x, double y, double r, double w, int color) { c.drawCircle((float) x * k, (float) y * k, (float) r * k, stroke(color, w)); }

    @Override public void poly(double[] v, int color) {
        Path q = new Path();
        for (int i = 0; i < v.length; i += 2) if (i == 0) q.moveTo((float) v[0] * k, (float) v[1] * k); else q.lineTo((float) v[i] * k, (float) v[i + 1] * k);
        q.close();
        c.drawPath(q, fill(color));
    }

    private Paint type(double size, boolean bold, int color) {
        fill(color).setTypeface(bold ? heavy : plain);
        p.setTextSize((float) size * k);
        return p;
    }

    @Override public void text(String s, double x, double y, double size, boolean bold, int color, int align) {
        type(size, bold, color).setTextAlign(align == LEFT ? Paint.Align.LEFT : align == RIGHT ? Paint.Align.RIGHT : Paint.Align.CENTER);
        c.drawText(s, (float) x * k, (float) y * k, p);
    }

    @Override public double width(String s, double size, boolean bold) { return type(size, bold, 0).measureText(s) / k; }

    @Override public void image(String file, int sx, int sy, int sw, int sh, double x, double y, double w, double h, double r, int tint) {
        Bitmap b = null;
        try (InputStream in = assets.open("www/" + file)) {
            BitmapFactory.Options o = new BitmapFactory.Options();
            if (sw > 0) {
                while (sw / (o.inSampleSize < 1 ? 2 : o.inSampleSize * 2) >= w * k) o.inSampleSize = Math.max(1, o.inSampleSize) * 2;
                BitmapRegionDecoder d = BitmapRegionDecoder.newInstance(in, false);
                b = d.decodeRegion(new Rect(sx, sy, sx + sw, sy + sh), o);
                d.recycle();
            } else {
                b = BitmapFactory.decodeStream(in, null, o);
            }
        } catch (IOException | RuntimeException e) {
            Log.w("Sky", "widget picture " + file);
        }
        if (b == null) return;
        BitmapShader s = new BitmapShader(b, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
        Matrix m = new Matrix();
        float z = (float) Math.max(w * k / b.getWidth(), h * k / b.getHeight()); // fills the box, cut evenly
        m.setScale(z, z);
        m.postTranslate((float) ((x + w / 2) * k - b.getWidth() * z / 2), (float) ((y + h / 2) * k - b.getHeight() * z / 2));
        s.setLocalMatrix(m);
        fill(0xffffffff).setShader(s);
        if (tint != 0) p.setColorFilter(new PorterDuffColorFilter(tint, PorterDuff.Mode.SRC_IN));
        c.drawRoundRect(rect(x, y, w, h), (float) r * k, (float) r * k, p);
        b.recycle();
    }
}
