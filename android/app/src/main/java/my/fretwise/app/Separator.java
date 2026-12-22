package my.fretwise.app;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtSession;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.util.HashMap;
import java.util.Map;

/** Splits music into bass, other and guitar with HTDemucs 6s. No Android classes, so it can be tested on a desktop. */
public final class Separator implements AutoCloseable {
    public static final int N = 343980, STEMS = 3, RATE = 44100;
    private static final int FFT = 4096, HOP = 1024, BINS = 2048, FRAMES = 336, PAD = 1536;
    private static final float NORM = 64f; // square root of FFT

    public interface Progress { boolean step(int done, int total); }

    private final OrtEnvironment env = OrtEnvironment.getEnvironment();
    private final OrtSession session;
    private final float[] window = new float[FFT], cos = new float[FFT / 2], sin = new float[FFT / 2];

    public Separator(String modelPath, int threads) throws Exception {
        try (OrtSession.SessionOptions o = new OrtSession.SessionOptions()) {
            o.setIntraOpNumThreads(threads);
            // Planning buffers ahead costs far more memory than it saves time here.
            o.setMemoryPatternOptimization(false);
            session = env.createSession(modelPath, o);
        }
        for (int i = 0; i < FFT; i++) window[i] = (float) (0.5 - 0.5 * Math.cos(2 * Math.PI * i / FFT));
        for (int i = 0; i < FFT / 2; i++) { cos[i] = (float) Math.cos(2 * Math.PI * i / FFT); sin[i] = (float) Math.sin(2 * Math.PI * i / FFT); }
    }

    /** Left and right at 44.1 kHz in, mono {bass, other, guitar} out. Returns null if progress says stop. */
    public float[][] separate(float[] left, float[] right, Progress progress) throws Exception {
        int total = left.length, fade = N / 4, stride = N - fade, chunks = Math.max(1, (int) Math.ceil((total - fade) / (double) stride));
        float[][] out = new float[STEMS][total];
        float[] weight = new float[total];
        for (int c = 0; c < chunks; c++) {
            if (!progress.step(c, chunks)) return null;
            int start = c * stride, len = Math.min(N, total - start);
            float[][] stems = chunk(left, right, start, len);
            for (int i = 0; i < len; i++) {
                float w = 1f;
                if (c > 0 && i < fade) w = (i + 1f) / fade;
                if (c < chunks - 1 && i >= N - fade) w = Math.min(w, (N - i) / (float) fade);
                weight[start + i] += w;
                for (int s = 0; s < STEMS; s++) out[s][start + i] += w * stems[s][i];
            }
        }
        for (int i = 0; i < total; i++) for (int s = 0; s < STEMS; s++) out[s][i] /= Math.max(weight[i], 1e-6f);
        progress.step(chunks, chunks);
        return out;
    }

    private static FloatBuffer direct(int floats) { return ByteBuffer.allocateDirect(floats * 4).order(ByteOrder.nativeOrder()).asFloatBuffer(); }

    private float[][] chunk(float[] left, float[] right, int start, int len) throws Exception {
        FloatBuffer mix = direct(2 * N), spec = direct(4 * BINS * FRAMES);
        for (int ch = 0; ch < 2; ch++) {
            float[] x = new float[N];
            System.arraycopy(ch == 0 ? left : right, start, x, 0, len);
            mix.position(ch * N); mix.put(x);
            stft(x, spec, ch * 2 * BINS * FRAMES);
        }
        mix.rewind(); spec.rewind();
        Map<String, OnnxTensor> in = new HashMap<>();
        try (OnnxTensor m = OnnxTensor.createTensor(env, mix, new long[] {1, 2, N});
             OnnxTensor s = OnnxTensor.createTensor(env, spec, new long[] {1, 4, BINS, FRAMES});
             OnnxTensor z = OnnxTensor.createTensor(env, new float[] {0f})) {
            in.put("mix", m); in.put("spec", s); in.put("zero_f", z);
            try (OrtSession.Result r = session.run(in)) {
                FloatBuffer so = ((OnnxTensor) r.get("spec_out").get()).getFloatBuffer(), wo = ((OnnxTensor) r.get("wave_out").get()).getFloatBuffer();
                float[][] out = new float[STEMS][N];
                for (int st = 0; st < STEMS; st++) {
                    // Both steps are linear, so the two channels can be averaged before the slow part.
                    int a = st * 4 * BINS * FRAMES, half = 2 * BINS * FRAMES, w = st * 2 * N;
                    istft(so, a, a + half, out[st]);
                    for (int i = 0; i < N; i++) out[st][i] += 0.5f * (wo.get(w + i) + wo.get(w + N + i));
                }
                return out;
            }
        }
    }

    /** Sample index after the two reflect paddings the model was trained with. */
    private static int mirror(int i, int n) { if (i < 0) i = -i; return i >= n ? 2 * (n - 1) - i : i; }

    private void stft(float[] x, FloatBuffer out, int at) {
        int padded = PAD + FRAMES * HOP + PAD;
        float[] re = new float[FFT], im = new float[FFT];
        for (int t = 0; t < FRAMES; t++) {
            int first = (t + 2) * HOP - FFT / 2;
            for (int i = 0; i < FFT; i++) { re[i] = x[mirror(mirror(first + i, padded) - PAD, N)] * window[i]; im[i] = 0; }
            fft(re, im);
            for (int k = 0; k < BINS; k++) { out.put(at + k * FRAMES + t, re[k] / NORM); out.put(at + (BINS + k) * FRAMES + t, im[k] / NORM); }
        }
    }

    private void istft(FloatBuffer z, int leftAt, int rightAt, float[] out) {
        int size = (FRAMES + 4) * HOP + FFT;
        float[] sum = new float[size], norm = new float[size], re = new float[FFT], im = new float[FFT];
        for (int t = 0; t < FRAMES + 4; t++) {
            int at = t * HOP;
            if (t >= 2 && t < FRAMES + 2) {
                java.util.Arrays.fill(re, 0); java.util.Arrays.fill(im, 0);
                for (int k = 0; k < BINS; k++) {
                    int r = k * FRAMES + t - 2, i = (BINS + k) * FRAMES + t - 2;
                    // Conjugate in, so a forward transform gives the inverse.
                    float a = 0.5f * (z.get(leftAt + r) + z.get(rightAt + r)), b = -0.5f * (z.get(leftAt + i) + z.get(rightAt + i));
                    re[k] = a; im[k] = k == 0 ? 0 : b;
                    if (k > 0) { re[FFT - k] = a; im[FFT - k] = -b; }
                }
                fft(re, im);
                for (int i = 0; i < FFT; i++) sum[at + i] += re[i] * window[i] / FFT * NORM;
            }
            for (int i = 0; i < FFT; i++) norm[at + i] += window[i] * window[i];
        }
        for (int i = 0; i < N; i++) { int p = i + PAD + FFT / 2; out[i] = sum[p] / Math.max(norm[p], 1e-8f); }
    }

    private void fft(float[] re, float[] im) {
        for (int i = 1, j = 0; i < FFT; i++) {
            int bit = FFT >> 1;
            for (; (j & bit) != 0; bit >>= 1) j ^= bit;
            j ^= bit;
            if (i < j) { float t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
        }
        for (int size = 2; size <= FFT; size <<= 1) {
            int half = size / 2, step = FFT / size;
            for (int i = 0; i < FFT; i += size) for (int j = 0, k = 0; j < half; j++, k += step) {
                int a = i + j, b = a + half;
                float c = cos[k], s = sin[k], tr = re[b] * c + im[b] * s, ti = im[b] * c - re[b] * s;
                re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
            }
        }
    }

    @Override public void close() throws Exception { session.close(); }
}
