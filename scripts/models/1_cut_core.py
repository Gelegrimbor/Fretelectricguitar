"""Cut HTDemucs 6s down to its network: spectrogram and waveform in, both branches out, STFT done by the caller."""
import onnx, sys
from onnx import helper as h, numpy_helper as nh, TensorProto as T
import numpy as np
m=onnx.shape_inference.infer_shapes(onnx.load(sys.argv[1])); G=m.graph
sh={v.name:[d.dim_value for d in v.type.tensor_type.shape.dim] for v in G.value_info}
cand=[(i,n.op_type,n.output[0]) for i,n in enumerate(G.node) if sh.get(n.output[0])==[1,4,2048,336]]; print(cand)
spec=cand[0][2] if len(sys.argv)<4 else sys.argv[3]
stems=[1,2,4] # bass, other, guitar
need={'/Add_3_output_0','/Add_4_output_0'}; keep=[]
for n in reversed(G.node):
    if any(o in need for o in n.output) and spec not in n.output: keep.append(n); need.update(i for i in n.input if i)
keep.reverse(); I=[t for t in G.initializer if t.name in need]; I.append(nh.from_array(np.array(stems,'i8'),'stem_ids'))
keep+= [h.make_node('Gather',['/Add_3_output_0','stem_ids'],['spec_out'],axis=1),h.make_node('Gather',['/Add_4_output_0','stem_ids'],['wave_out'],axis=1)]
f=lambda n,s:h.make_tensor_value_info(n,T.FLOAT,s)
g=h.make_graph(keep,'htdemucs6s_core',[f('mix',[1,2,343980]),f(spec,[1,4,2048,336])],[f('spec_out',[1,3,4,2048,336]),f('wave_out',[1,3,2,343980])],I)
for n in g.node:
    for i,x in enumerate(n.input):
        if x==spec: n.input[i]='spec'
g.input[1].name='spec'; o=h.make_model(g,opset_imports=m.opset_import,ir_version=m.ir_version); onnx.checker.check_model(o); onnx.save(o,sys.argv[2]); print(len(keep),'nodes', [i for i in need if i.startswith('mix')])
