import java.nio.*; import java.nio.file.*; import my.fretwise.app.Separator;
/** Desktop check of the separator: java SeparatorCheck in.f32 split.onnx out.f32 (44.1 kHz stereo floats in). */
public class SeparatorCheck { public static void main(String[] a) throws Exception {
  FloatBuffer f=ByteBuffer.wrap(Files.readAllBytes(Path.of(a[0]))).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer(); int n=f.remaining()/2; float[] l=new float[n],r=new float[n]; for(int i=0;i<n;i++){l[i]=f.get();r[i]=f.get();}
  try(Separator s=new Separator(a[1],4)){ long t=System.nanoTime(); float[][] o=s.separate(l,r,(d,k)->{System.out.println("chunk "+d+"/"+k);return true;}); System.out.println("sec "+(System.nanoTime()-t)/1e9);
   ByteBuffer b=ByteBuffer.allocate(n*12).order(ByteOrder.LITTLE_ENDIAN); for(float[] x:o)for(float v:x)b.putFloat(v); Files.write(Path.of(a[2]),b.array()); }
  for(String s:Files.readAllLines(Path.of("/proc/self/status"))) if(s.startsWith("VmHWM")) System.out.println(s); } }
