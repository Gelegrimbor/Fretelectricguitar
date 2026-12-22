"""Hide static shapes so the runtime frees each buffer at once instead of planning reuse (2.3 GB -> under 1 GB)."""
import onnx,sys,numpy as np
from onnx import helper as h, numpy_helper as nh, TensorProto as T
m=onnx.load(sys.argv[1]); g=m.graph; every=int(sys.argv[3])
del g.value_info[:]
for v in list(g.input)+list(g.output):
    r=len(v.type.tensor_type.shape.dim); del v.type.tensor_type.shape.dim[:]
    for _ in range(r): v.type.tensor_type.shape.dim.add()
if every: # reshape targets come in as inputs, so sizes stay unknown after every reshape too
    ini={t.name:t for t in g.initializer}; use=set()
    for n in g.node:
        if n.op_type=='Reshape' and n.input[1] in ini: use.add(n.input[1])
    pad=h.make_node('Cast',['zero_f'],['zero_i'],to=7); g.input.append(h.make_tensor_value_info('zero_f',T.FLOAT,[None])); new=[pad]
    for u in use: new.append(h.make_node('Add',[u,'zero_i'],[u+'__dyn']))
    for n in g.node:
        if n.op_type=='Reshape' and n.input[1] in use: n.input[1]+='__dyn'
    old=list(g.node); del g.node[:]; g.node.extend(new+old)
onnx.checker.check_model(m); onnx.save(m,sys.argv[2])
