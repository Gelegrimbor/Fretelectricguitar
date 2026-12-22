import onnxruntime as ort, sys
o=ort.SessionOptions(); o.graph_optimization_level={'b':ort.GraphOptimizationLevel.ORT_ENABLE_BASIC,'e':ort.GraphOptimizationLevel.ORT_ENABLE_EXTENDED}[sys.argv[3]]; o.optimized_model_filepath=sys.argv[2]
ort.InferenceSession(sys.argv[1],o,providers=['CPUExecutionProvider'])
