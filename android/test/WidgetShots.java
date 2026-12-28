package app.sky.observatory;

import java.awt.AlphaComposite;
import java.awt.BasicStroke;
import java.awt.Color;
import java.awt.Font;
import java.awt.GradientPaint;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.font.TextAttribute;
import java.awt.font.TextLayout;
import java.awt.geom.Ellipse2D;
import java.awt.geom.Line2D;
import java.awt.geom.Path2D;
import java.awt.geom.RoundRectangle2D;
import java.awt.image.BufferedImage;
import java.io.File;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import javax.imageio.ImageIO;

/** Draws the widgets on a plain JVM with the same code as the phone (Faces), so that they can be looked at. Args: www folder, widgets.json, weather.json, rain.json, now, out folder, name:kind:w:h ... */
public final class WidgetShots {
    static final class Java2D implements Pen {
        static Font plain, heavy;
        static final Map<String, BufferedImage> pics = new HashMap<String, BufferedImage>();
        static String www;
        final Graphics2D g;
        final double k;
        final double W, H;
        int off;

        Java2D(BufferedImage b, double k) {
            g = b.createGraphics();
            this.k = k;
            W = b.getWidth() / k;
            H = b.getHeight() / k;
            g.scale(k, k);
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
            g.setRenderingHint(RenderingHints.KEY_FRACTIONALMETRICS, RenderingHints.VALUE_FRACTIONALMETRICS_ON);
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
        }

        Color c(int v) { return new Color(v, true); }

        @Override public void box(double x, double y, double w, double h, double r, int a, int b) {
            g.setPaint(a == b ? c(a) : new GradientPaint(0, (float) y, c(a), 0, (float) (y + h), c(b)));
            g.fill(new RoundRectangle2D.Double(x, y, w, h, 2 * r, 2 * r));
        }

        @Override public void line(double x1, double y1, double x2, double y2, double w, int v) { g.setPaint(c(v)); g.setStroke(new BasicStroke((float) w, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND)); g.draw(new Line2D.Double(x1, y1, x2, y2)); }

        @Override public void disc(double x, double y, double r, int v) { g.setPaint(c(v)); g.fill(new Ellipse2D.Double(x - r, y - r, 2 * r, 2 * r)); }

        @Override public void ring(double x, double y, double r, double w, int v) { g.setPaint(c(v)); g.setStroke(new BasicStroke((float) w)); g.draw(new Ellipse2D.Double(x - r, y - r, 2 * r, 2 * r)); }

        @Override public void poly(double[] v, int q) { Path2D p = new Path2D.Double(); for (int i = 0; i < v.length; i += 2) if (i == 0) p.moveTo(v[0], v[1]); else p.lineTo(v[i], v[i + 1]); p.closePath(); g.setPaint(c(q)); g.fill(p); }

        TextLayout lay(String s, double size, boolean bold) {
            Map<TextAttribute, Object> m = new HashMap<TextAttribute, Object>();
            m.put(TextAttribute.FONT, (bold ? heavy : plain).deriveFont((float) size));
            if (s.startsWith("\u200f")) m.put(TextAttribute.RUN_DIRECTION, TextAttribute.RUN_DIRECTION_RTL);
            return new TextLayout(s.isEmpty() ? " " : s, m, g.getFontRenderContext());
        }

        @Override public void text(String s, double x, double y, double size, boolean bold, int v, int align) {
            TextLayout t = lay(s, size, bold);
            double w = t.getAdvance(), a = align == LEFT ? x : align == RIGHT ? x - w : x - w / 2;
            if (a < -1 || a + w > W + 1 || y > H + 1 || y - size * .7 < -1) { off++; System.out.println("OFF THE EDGE: " + s + " " + (int) a + ".." + (int) (a + w) + " of " + (int) W + ", y " + (int) y + " of " + (int) H); }
            g.setPaint(c(v));
            t.draw(g, (float) a, (float) y);
        }

        @Override public double width(String s, double size, boolean bold) { return s.isEmpty() ? 0 : lay(s, size, bold).getAdvance(); }

        @Override public void image(String f, int sx, int sy, int sw, int sh, double x, double y, double w, double h, double r, int tint) {
            try {
                BufferedImage b = pics.get(f);
                if (b == null) { File q = new File(www, f.replace(".webp", ".webp.png")); b = ImageIO.read(q.exists() ? q : new File(www, f)); pics.put(f, b); }
                if (sw > 0) b = b.getSubimage(sx, sy, sw, sh);
                int pw = (int) Math.ceil(w * k), ph = (int) Math.ceil(h * k);
                BufferedImage o = new BufferedImage(pw, ph, BufferedImage.TYPE_INT_ARGB);
                Graphics2D q = o.createGraphics();
                q.setRenderingHints(g.getRenderingHints());
                q.fill(new RoundRectangle2D.Double(0, 0, pw, ph, 2 * r * k, 2 * r * k));
                q.setComposite(AlphaComposite.SrcIn);
                double z = Math.max((double) pw / b.getWidth(), (double) ph / b.getHeight());
                int iw = (int) Math.ceil(b.getWidth() * z), ih = (int) Math.ceil(b.getHeight() * z);
                BufferedImage l = new BufferedImage(pw, ph, BufferedImage.TYPE_INT_ARGB);
                Graphics2D e = l.createGraphics();
                e.setRenderingHints(g.getRenderingHints());
                e.drawImage(b, (pw - iw) / 2, (ph - ih) / 2, iw, ih, null);
                if (tint != 0) { e.setComposite(AlphaComposite.SrcIn); e.setPaint(c(tint)); e.fillRect(0, 0, pw, ph); }
                q.drawImage(l, 0, 0, null);
                java.awt.geom.AffineTransform t = g.getTransform();
                g.translate(x, y);
                g.scale(1 / k, 1 / k);
                g.drawImage(o, 0, 0, null);
                g.setTransform(t);
            } catch (Exception ex) { throw new IllegalStateException(f, ex); }
        }
    }

    static Map<String, Object> read(String f) throws Exception { return f.equals("-") ? Collections.<String, Object>emptyMap() : Json.map(Json.parse(new String(Files.readAllBytes(Paths.get(f)), "UTF-8"))); }

    public static void main(String[] a) throws Exception {
        Java2D.www = a[0];
        Java2D.plain = Font.createFont(Font.TRUETYPE_FONT, new File(a[0], "fonts/widget-400.ttf"));
        Java2D.heavy = Font.createFont(Font.TRUETYPE_FONT, new File(a[0], "fonts/widget-700.ttf"));
        Map<String, Object> d = read(a[1]), wx = read(a[2]), rain = read(a[3]);
        long now = Long.parseLong(a[4]);
        double k = 2.625;
        int bad = 0;
        for (int i = 6; i < a.length; i++) {
            String[] s = a[i].split(":");
            int w = Integer.parseInt(s[2]), h = Integer.parseInt(s[3]);
            BufferedImage b = new BufferedImage((int) (w * k), (int) (h * k), BufferedImage.TYPE_INT_ARGB);
            double z = Faces.shrink(s[1], w, h);
            Java2D p = new Java2D(b, k / z);
            Faces f = Faces.draw(s[1], p, w * z, h * z, d, wx, rain, now, s.length > 4 ? Integer.parseInt(s[4]) : 0, Integer.getInteger("style", 0), Integer.getInteger("button", 0));
            if (p.off > 0) { bad += p.off; System.out.println("  in " + a[i]); }
            if (f.spoken.isEmpty()) { bad++; System.out.println("NOTHING SPOKEN " + a[i]); }
            ImageIO.write(b, "png", new File(a[5], s[0] + ".png"));
        }
        System.out.println(a.length - 6 + " widgets, " + bad + " problems");
        if (bad > 0) System.exit(1);
    }
}
