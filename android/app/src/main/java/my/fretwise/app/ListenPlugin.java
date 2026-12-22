package my.fretwise.app;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtSession;
import android.app.ActivityManager;
import android.content.Context;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.nio.ShortBuffer;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Runs the listening models with all of the phone's fast cores. Everything stays on the phone. */
@CapacitorPlugin(name = "Listen")
public class ListenPlugin extends Plugin {
    private static final long NEEDED = 1_500_000_000L;
    private final ExecutorService queue = Executors.newSingleThreadExecutor();
    private final Map<String, OrtSession> open = new HashMap<>();
    private volatile boolean stop = false;

    private static int threads() { return Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors() / 2)); }

    /** Models ship inside the app but must be real files to be opened without loading them into Java memory. */
    private String model(String name) throws Exception {
        Context c = getContext();
        long version = c.getPackageManager().getPackageInfo(c.getPackageName(), 0).lastUpdateTime;
        File dir = new File(c.getNoBackupFilesDir(), "models"), file = new File(dir, version + "-" + name + ".onnx");
        if (file.exists()) return file.getPath();
        dir.mkdirs();
        File[] old = dir.listFiles();
        if (old != null) for (File f : old) if (!f.getName().startsWith(version + "-")) f.delete();
        File part = new File(dir, name + ".part");
        try (InputStream in = c.getAssets().open("models/" + name + ".onnx"); OutputStream out = new FileOutputStream(part)) {
            byte[] b = new byte[1 << 16];
            for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
        }
        if (!part.renameTo(file)) throw new java.io.IOException("Not enough storage");
        return file.getPath();
    }

    @PluginMethod
    public void run(PluginCall call) {
        queue.execute(() -> {
            try {
                String name = "chords".equals(call.getString("model")) ? "btc" : "beat";
                OrtEnvironment env = OrtEnvironment.getEnvironment();
                OrtSession s = open.get(name);
                if (s == null) {
                    try (OrtSession.SessionOptions o = new OrtSession.SessionOptions()) { o.setIntraOpNumThreads(threads()); s = env.createSession(model(name), o); }
                    open.put(name, s);
                }
                byte[] raw = Base64.decode(call.getString("data"), Base64.NO_WRAP);
                ByteBuffer data = ByteBuffer.allocateDirect(raw.length).order(ByteOrder.LITTLE_ENDIAN);
                data.put(raw).rewind();
                JSArray d = call.getArray("dims");
                long[] dims = new long[d.length()];
                for (int i = 0; i < dims.length; i++) dims[i] = d.getLong(i);
                JSArray result = new JSArray();
                try (OnnxTensor in = OnnxTensor.createTensor(env, data.asFloatBuffer(), dims);
                     OrtSession.Result r = s.run(Collections.singletonMap(s.getInputNames().iterator().next(), in))) {
                    for (Map.Entry<String, ai.onnxruntime.OnnxValue> e : r) {
                        FloatBuffer f = ((OnnxTensor) e.getValue()).getFloatBuffer();
                        ByteBuffer b = ByteBuffer.allocate(f.remaining() * 4).order(ByteOrder.LITTLE_ENDIAN);
                        b.asFloatBuffer().put(f);
                        result.put(Base64.encodeToString(b.array(), Base64.NO_WRAP));
                    }
                }
                call.resolve(new JSObject().put("out", result));
            } catch (Throwable t) { call.reject("The listener failed: " + t.getMessage()); }
        });
    }

    /** Interleaved 16-bit stereo at 44.1 kHz in; mono 16-bit bass, other and guitar out. */
    @PluginMethod
    public void separate(PluginCall call) {
        stop = false;
        queue.execute(() -> {
            try {
                ActivityManager.MemoryInfo m = new ActivityManager.MemoryInfo();
                ((ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE)).getMemoryInfo(m);
                if (m.availMem < NEEDED) { call.reject("Your phone is low on free memory. Close other apps and try again.", "MEMORY"); return; }
                for (OrtSession s : open.values()) s.close();
                open.clear();
                ShortBuffer pcm = ByteBuffer.wrap(Base64.decode(call.getString("pcm"), Base64.NO_WRAP)).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer();
                int n = pcm.remaining() / 2;
                float[] l = new float[n], r = new float[n];
                for (int i = 0; i < n; i++) { l[i] = pcm.get() / 32768f; r[i] = pcm.get() / 32768f; }
                float[][] out;
                try (Separator sep = new Separator(model("split"), threads())) {
                    out = sep.separate(l, r, (done, total) -> { notifyListeners("progress", new JSObject().put("p", done / (double) total)); return !stop; });
                }
                if (out == null) { call.reject("Stopped", "STOPPED"); return; }
                JSObject res = new JSObject();
                String[] names = {"bass", "other", "guitar"};
                for (int s = 0; s < names.length; s++) {
                    ByteBuffer b = ByteBuffer.allocate(n * 2).order(ByteOrder.LITTLE_ENDIAN);
                    for (float v : out[s]) b.putShort((short) Math.max(-32768, Math.min(32767, Math.round(v * 32768f))));
                    out[s] = null;
                    res.put(names[s], Base64.encodeToString(b.array(), Base64.NO_WRAP));
                }
                call.resolve(res);
            } catch (Throwable t) { call.reject("Could not separate the instruments: " + t.getMessage()); }
        });
    }

    @PluginMethod
    public void stop(PluginCall call) { stop = true; call.resolve(); }

    @Override
    protected void handleOnDestroy() { stop = true; queue.shutdown(); }
}
