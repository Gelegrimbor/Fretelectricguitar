"""Store big weights as 16-bit floats. The runtime widens them again when it loads the model."""
import onnx,sys,numpy as np
from onnx import helper as h, numpy_helper as nh
m=onnx.load(sys.argv[1]); C=[]; big=0
for t in m.graph.initializer:
    if t.data_type==1 and np.prod(t.dims)>1024:
        a=nh.to_array(t); n=t.name; big+=1; t.CopyFrom(nh.from_array(a.astype('f2'),n+'__h')); C.append(h.make_node('Cast',[n+'__h'],[n],to=1))
nodes=C+list(m.graph.node); del m.graph.node[:]; m.graph.node.extend(nodes); onnx.save(m,sys.argv[2]); print(big)
