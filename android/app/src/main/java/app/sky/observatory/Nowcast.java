package app.sky.observatory;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** The same calculation as nowcast.js, for widgets and alerts while the app is closed. android/test compares the two. */
final class Nowcast {
    static final int N = 512, M = 128, S = 8, B = 8, RAIN = 19, HORIZON = 90, W = 2 * S + 1;
    private static final int[] PAL = {0x88ddee, 0x6cd1eb, 0x51c5e8, 0x36bae5, 0x1baee2, 0x00a3e0, 0x009ad5, 0x0091ca, 0x0088bf, 0x007fb4, 0x0077aa, 0x0070a3, 0x00699c, 0x006295, 0x005b8e, 0x005588, 0x005180, 0x004e78,
        0x004a70, 0x004768, 0xffee00, 0xffe000, 0xffd200, 0xffc500, 0xffb700, 0xffaa00, 0xff9f00, 0xff9500, 0xff8b00, 0xff8100, 0xff4400, 0xf23600, 0xe62800, 0xd91b00, 0xcd0d00, 0xc10000, 0xa80000, 0x8f0000, 0x760000,
        0x5d0000, 0xffaaff, 0xff9fff, 0xff95ff, 0xff8bff, 0xff81ff, 0xff77ff, 0xff6cff, 0xff62ff, 0xff58ff, 0xff4eff, 0xffffff};
    private static final double[] TRUE = {.03, .2, .26, .32, .37, .42, .48, .55, .62, .72, .85};

    /** How often rain really came when the picture said so; see docs/SCIENTIFIC_ACCURACY.md. */
    static double chance(double s, double lead) {
        double x = Math.max(0, Math.min(1, s)) * 10;
        int i = Math.min(9, (int) x);
        return Math.max(.03, (TRUE[i] + (TRUE[i + 1] - TRUE[i]) * (x - i)) * Math.exp(-Math.max(0, lead - 5) / 40));
    }

    static final class Motion {
        double u, v, q;
        double[][] g;
    }

    static final class Read {
        String kind = "unknown";
        int start, stop = -1, until, at; // stop -1: not within the horizon
        double mm, chance, p;
    }

    private Nowcast() {}

    /** ARGB pixels to dBZ. */
    static byte[] decode(int[] px) {
        byte[] o = new byte[N * N];
        int lastK = -1, lastV = 0;
        for (int i = 0; i < o.length; i++) {
            int a = px[i] >>> 24, k = px[i] & 0xffffff;
            if (a < 8) continue;
            if (a < 250) { o[i] = 8; continue; }
            if (k != lastK) {
                int b = Integer.MAX_VALUE;
                for (int j = 0; j < PAL.length; j++) {
                    int c = PAL[j], d = Math.abs((c >> 16) - (k >> 16)) + Math.abs((c >> 8 & 255) - (k >> 8 & 255)) + Math.abs((c & 255) - (k & 255));
                    if (d < b) { b = d; lastV = 15 + j; }
                }
                lastK = k;
            }
            o[i] = (byte) lastV;
        }
        return o;
    }

    static double rate(int z) { return z < 15 ? 0 : Math.pow(Math.pow(10, z / 10.0) / 200, 1 / 1.6); }

    static double kmPx(double lat) { return 40075.017 * Math.cos(lat * Math.PI / 180) / (N * 128); }

    /** Pixel position on the world map at zoom 7. */
    static double[] merc(double lat, double lon) {
        double t = Math.tan(lat * Math.PI / 180);
        return new double[] {(lon + 180) / 360 * N * 128, (1 - Math.log(t + Math.sqrt(t * t + 1)) / Math.PI) / 2 * N * 128};
    }

    private static float[] small(byte[] f) {
        float[] o = new float[M * M];
        int q = N / M;
        for (int y = 0; y < N; y++) for (int x = 0; x < N; x++) { int z = f[y * N + x]; if (z >= 15) o[y / q * M + x / q] += Math.min(z, 45) - 10; }
        for (int i = 0; i < o.length; i++) o[i] = (float) Math.sqrt(o[i] / (q * q));
        return o;
    }

    /** times in seconds. Null when there is too little rain to follow. */
    @SuppressWarnings("lossy-conversions")
    static Motion motion(byte[][] frames, double[] times) {
        int n = frames.length, bs = M / B;
        float[][] f = new float[n][];
        for (int i = 0; i < n; i++) f[i] = small(frames[i]);
        float[] num = new float[B * B * W * W], en = new float[B * B * W * W];
        double tot = 0;
        int[] ax = new int[W * W], ay = new int[W * W];
        for (int k = 1; k < n; k++) {
            float[] a = f[k - 1], b = f[k];
            double dt = (times[k] - times[k - 1]) / 600;
            if (dt < .4 || dt > 2.1) continue;
            double w = Math.pow(.8, n - 1 - k);
            for (int j = -S, t = 0; j <= S; j++) for (int i = -S; i <= S; i++, t++) { ax[t] = (int) Math.floor(i * dt + .5); ay[t] = (int) Math.floor(j * dt + .5); }
            for (int y = 0; y < M; y++) for (int x = 0; x < M; x++) {
                float v = a[y * M + x];
                if (v == 0 && b[y * M + x] == 0) continue;
                tot += w * v;
                int o = (y / bs * B + x / bs) * W * W;
                for (int t = 0; t < W * W; t++) {
                    int X = x + ax[t], Y = y + ay[t];
                    if (X < 0 || Y < 0 || X >= M || Y >= M) continue;
                    float q = b[Y * M + X];
                    if (v != 0) { num[o + t] += w * v * q * 2; en[o + t] += w * (v * v + q * q); }
                    else if (q != 0) en[o + t] += w * q * q * .25;
                }
            }
        }
        if (tot < 12) return null;
        Motion m = pick(num, en, -1), all = m;
        m.g = new double[B * B][];
        for (int c = 0; c < B * B; c++) {
            Motion l = pick(num, en, c);
            double far = Math.hypot(l.u - all.u, l.v - all.v), k = Math.exp(-(far / 22) * (far / 22)) * Math.min(1, l.q / Math.max(.05, all.q));
            m.g[c] = new double[] {all.u + (l.u - all.u) * k, all.v + (l.v - all.v) * k};
        }
        return m;
    }

    private static Motion pick(float[] num, float[] en, int at) {
        double[] s = new double[W * W], e = new double[W * W];
        for (int c = 0; c < B * B; c++) {
            int dx = c % B - at % B, dy = c / B - at / B;
            double w = at < 0 ? 1 : Math.exp(-(dx * dx + dy * dy) / 3.0) + .06;
            for (int t = 0; t < W * W; t++) { s[t] += w * num[c * W * W + t]; e[t] += w * en[c * W * W + t]; }
        }
        for (int t = 0; t < W * W; t++) s[t] /= e[t] + 1e-6;
        double best = 0;
        int bi = S * W + S;
        for (int j = 1; j < W - 1; j++) for (int i = 1; i < W - 1; i++) {
            double v = 0;
            for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) v += (x != 0 ? 1 : 2) * (y != 0 ? 1 : 2) * s[(j + y) * W + i + x];
            v /= 16;
            if (v > best) { best = v; bi = j * W + i; }
        }
        Motion m = new Motion();
        m.u = (bi % W - S + sub(s[bi - 1], s[bi], s[bi + 1])) * N / M;
        m.v = (bi / W - S + sub(s[bi - W], s[bi], s[bi + W])) * N / M;
        m.q = best;
        return m;
    }

    private static double sub(double l, double c, double r) { double d = l - 2 * c + r; return d < -1e-6 ? Math.max(-.5, Math.min(.5, (l - r) / (2 * d))) : 0; }

    private static double[] at(Motion m, double x, double y) {
        double bs = N / (double) B, X = Math.max(0, Math.min(B - 1.001, x / bs - .5)), Y = Math.max(0, Math.min(B - 1.001, y / bs - .5));
        int i = (int) X, j = (int) Y;
        double a = X - i, b = Y - j;
        double[] p = m.g[j * B + i], q = m.g[j * B + i + 1], r = m.g[(j + 1) * B + i], s = m.g[(j + 1) * B + i + 1], o = new double[2];
        for (int k = 0; k < 2; k++) o[k] = (p[k] * (1 - a) + q[k] * a) * (1 - b) + (r[k] * (1 - a) + s[k] * a) * b;
        return o;
    }

    private static double[] look(byte[] f, double x, double y, double r) {
        double n = 0, h = 0, s = 0;
        int R = (int) Math.ceil(r);
        for (int j = -R; j <= R; j++) for (int i = -R; i <= R; i++) {
            double d = Math.hypot(i, j);
            if (d > r) continue;
            int X = (int) Math.floor(x + i + .5), Y = (int) Math.floor(y + j + .5);
            if (X < 0 || Y < 0 || X >= N || Y >= N) return null;
            double w = 1 - d / (r + 1) * .6;
            int z = f[Y * N + X];
            n += w;
            if (z >= RAIN) { h += w; s += w * rate(z); }
        }
        return new double[] {h / n, h > 0 ? s / h : 0};
    }

    /** Every two minutes from now: {minute, share of rain, mm per hour}. Shorter than the horizon when the trail leaves the picture. */
    static double[][] series(byte[] last, Motion m, double x, double y, double km, double age) {
        double[][] o = new double[HORIZON / 2 + 1][];
        int n = 0;
        double t = 0;
        for (int q = 0; q <= HORIZON; q += 2) {
            double to = q + age;
            while (t < to) {
                double d = Math.min(2, to - t);
                if (m != null) { double[] v = at(m, x, y); x -= v[0] * d / 10; y -= v[1] * d / 10; }
                t += d;
            }
            double[] l = look(last, x, y, (1.1 + to * .055) / km);
            if (l == null) break;
            o[n++] = new double[] {q, l[0], l[1]};
        }
        double[][] r = new double[n][];
        System.arraycopy(o, 0, r, 0, n);
        return r;
    }

    /** {chance, mm per hour} for every five minutes; the same as the bars in radar.js. */
    static List<Object> bars(double[][] s, double age) {
        List<Object> o = new ArrayList<Object>();
        for (int m = 0; m < HORIZON; m += 5) {
            double top = 0, a = 0, w = 0;
            for (double[] q : s) if (q[0] >= m && q[0] < m + 5) { top = Math.max(top, q[1]); a += q[2] * q[1]; w += q[1]; }
            double p = chance(top, m + age);
            o.add(Arrays.<Object>asList(p < .15 ? 0 : Math.round(p * 1000) / 1000.0, Math.round(a / Math.max(.001, w) * 100) / 100.0));
        }
        return o;
    }

    /** Kilometres to the nearest rain in the picture, -1 when there is none. Single specks do not count. */
    static double near(byte[] f, double x, double y, double km) {
        double best = -1;
        for (int j = 1; j < N - 1; j++) for (int i = 1; i < N - 1; i++) {
            if (f[j * N + i] < RAIN || f[j * N + i - 1] < RAIN && f[j * N + i + 1] < RAIN && f[(j - 1) * N + i] < RAIN && f[(j + 1) * N + i] < RAIN) continue;
            double d = Math.hypot(i - x, j - y) * km;
            if (best < 0 || d < best) best = d;
        }
        return Math.round(best * 10) / 10.0;
    }

    static Read read(double[][] o, double age) {
        Read r = kinds(o);
        if (r.kind.equals("unknown")) return r;
        boolean span = r.kind.equals("coming") || r.kind.equals("raining");
        for (double[] q : o) if (!span || q[0] >= r.start && (r.stop < 0 || q[0] < r.stop)) r.p = Math.max(r.p, chance(q[1], q[0] + age));
        if (r.kind.equals("coming") && r.p < .3) { r.kind = "maybe"; r.at = r.start; }
        if (r.kind.equals("maybe") && r.p < .12) r.kind = "dry";
        return r;
    }

    private static Read kinds(double[][] o) {
        Read r = new Read();
        int n = o.length;
        if (n == 0) return r;
        boolean now = o[0][1] >= .42;
        int s = now ? 0 : -1, e = -1;
        if (!now) for (int i = 0; i < n; i++) if (o[i][1] >= .5 && o[Math.min(i + 1, n - 1)][1] >= .45) { s = i; while (s > 0 && o[s - 1][1] >= .42) s--; break; }
        r.until = (int) o[n - 1][0];
        if (s < 0) {
            int b = 0;
            for (int i = 1; i < n; i++) if (o[i][1] > o[b][1]) b = i;
            r.kind = o[b][1] >= .25 ? "maybe" : "dry";
            r.at = (int) o[b][0];
            r.chance = o[b][1];
            return r;
        }
        for (int i = s + 1; i < n; i++) if (o[i][1] < .32 && o[Math.min(i + 1, n - 1)][1] < .32) { e = i; break; }
        double a = 0, w = 0;
        for (int i = s; i < (e < 0 ? n : e); i++) { a += o[i][2] * o[i][1]; w += o[i][1]; r.chance = Math.max(r.chance, o[i][1]); }
        r.mm = a / Math.max(1e-6, w);
        r.kind = now ? "raining" : "coming";
        r.start = (int) o[s][0];
        r.stop = e < 0 ? -1 : (int) o[e][0];
        return r;
    }
}
