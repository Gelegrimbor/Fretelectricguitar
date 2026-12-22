"""Rebuild BTC (ISMIR 2019, MIT) as an ONNX graph straight from its weights. No PyTorch needed."""
import pickle, sys, collections, numpy as np, onnx
from onnx import helper as h, numpy_helper as nh, TensorProto as T
def load(p):
    """Restricted reader for an old-style torch checkpoint: only tensors and plain containers are allowed."""
    D={'FloatStorage':'<f4','DoubleStorage':'<f8','LongStorage':'<i8','IntStorage':'<i4'}
    class Lazy:
        def __init__(s,st,off,size,stride,*a): s.st,s.off,s.size,s.stride=st,off,size,stride
    class U(pickle.Unpickler):
        def find_class(s,m,n):
            if n in D: return n
            if n in('_rebuild_tensor_v2','_rebuild_tensor'): return Lazy
            if n=='OrderedDict': return collections.OrderedDict
            if n=='_rebuild_parameter': return lambda t,*a:t
            if n=='scalar' and m.startswith('numpy'): return lambda dt,b: np.frombuffer(b,dt)[0]
            if n=='dtype' and m=='numpy': return np.dtype
            if (m,n)==('_codecs','encode'): return lambda t,e: t.encode(e)
            raise ValueError(f'blocked {m}.{n}')
        def persistent_load(s,pid): return pid[1],pid[2]
    f=open(p,'rb')
    for _ in range(3): U(f).load()
    obj=U(f).load(); keys=U(f).load(); store={}; types={}
    def walk(o):
        if isinstance(o,Lazy): types[o.st[1]]=D[o.st[0]]
        elif isinstance(o,dict): [walk(v) for v in o.values()]
        elif isinstance(o,(list,tuple)): [walk(v) for v in o]
    walk(obj)
    for k in keys:
        n=int(np.frombuffer(f.read(8),'<i8')[0]); dt=np.dtype(types[k]); store[k]=np.frombuffer(f.read(n*dt.itemsize),dt)
    def real(o):
        if isinstance(o,Lazy):
            b=store[o.st[1]]; return np.lib.stride_tricks.as_strided(b[o.off:],o.size,[s*b.itemsize for s in o.stride]).copy() if o.size else b[o.off]
        if isinstance(o,dict): return {k:real(v) for k,v in o.items()}
        if isinstance(o,(list,tuple)): return [real(v) for v in o]
        return o
    return real(obj)
def build(w,mean,std,T_=108,H=128,heads=4,F_=144,C=170):
    N,I=[],[]; n=[0]
    def c(a,name=None):
        name=name or f'c{len(I)}'; I.append(nh.from_array(np.ascontiguousarray(a),name)); return name
    def op(t,*i,**k):
        n[0]+=1; o=f't{n[0]}'; N.append(h.make_node(t,list(i),[o],**k)); return o
    f32=lambda v:c(np.array(v,'f4'))
    g=lambda k:w[k].astype('f4')
    def norm(x,p):
        m=op('ReduceMean',x,axes=[-1]); d=op('Sub',x,m); v=op('Mul',op('ReduceMean',op('Mul',d,d),axes=[-1]),f32(H/(H-1)))
        return op('Add',op('Mul',op('Div',d,op('Add',op('Sqrt',v),f32(1e-6))),c(g(p+'.gamma'))),c(g(p+'.beta')))
    split=c(np.array([0,T_,heads,H//heads],'i8')); merge=c(np.array([0,T_,H],'i8'))
    def block(x,p,mask):
        y=norm(x,p+'.layer_norm_mha'); q=lambda nm:op('Transpose',op('Reshape',op('MatMul',y,c(g(f'{p}.multi_head_attention.{nm}_linear.weight').T)),split),perm=[0,2,1,3])
        Q,K,V=q('query'),q('key'),q('value')
        a=op('Softmax',op('Add',op('Mul',op('MatMul',Q,op('Transpose',K,perm=[0,1,3,2])),f32((H//heads)**-.5)),mask),axis=-1)
        o=op('MatMul',op('Reshape',op('Transpose',op('MatMul',a,V),perm=[0,2,1,3]),merge),c(g(p+'.multi_head_attention.output_linear.weight').T))
        x=op('Add',x,o); y=op('Transpose',norm(x,p+'.layer_norm_ffn'),perm=[0,2,1])
        for l in (0,1): y=op('Relu',op('Conv',y,c(g(f'{p}.positionwise_convolution.layers.{l}.conv.weight')),c(g(f'{p}.positionwise_convolution.layers.{l}.conv.bias')),pads=[1,1]))
        return op('Add',x,op('Transpose',y,perm=[0,2,1]))
    pos=np.arange(T_)[:,None]*np.exp(np.arange(H//2)*-(np.log(1e4)/(H//2-1)))[None]
    x=op('Div',op('Sub','cqt',f32(mean)),f32(std)); x=op('Add',op('MatMul',x,c(g('self_attn_layers.embedding_proj.weight').T)),c(np.concatenate([np.sin(pos),np.cos(pos)],1)[None].astype('f4')))
    fut=np.triu(np.full((T_,T_),-1e9,'f4'),1)[None,None]; M1,M2=c(fut),c(fut.transpose(0,1,3,2))
    for l in range(8):
        p=f'self_attn_layers.self_attn_layers.{l}.'
        x=op('Add',op('MatMul',op('Concat',block(x,p+'attn_block',M1),block(x,p+'backward_attn_block',M2),axis=2),c(g(p+'linear.weight').T)),c(g(p+'linear.bias')))
    x=op('Add',op('MatMul',norm(x,'self_attn_layers.layer_norm'),c(g('output_layer.output_projection.weight').T)),c(g('output_layer.output_projection.bias')))
    N.append(h.make_node('LogSoftmax',[x],['logp'],axis=-1))
    G=h.make_graph(N,'btc',[h.make_tensor_value_info('cqt',T.FLOAT,['n',T_,F_])],[h.make_tensor_value_info('logp',T.FLOAT,['n',T_,C])],I)
    m=h.make_model(G,opset_imports=[h.make_opsetid('',13)],ir_version=8); onnx.checker.check_model(m); return m
if __name__=='__main__':
    d=load(sys.argv[1]); print({k:(v if not isinstance(v,dict) else len(v)) for k,v in d.items()}); w=d['model']
    print([k for k in w if '.0.' in k and 'backward' not in k][:14])
    m=build(w,float(d['mean']),float(d['std'])); onnx.save(m,sys.argv[2])
