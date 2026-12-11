import os, resource, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import bench as B
base = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024
which = sys.argv[1]
x16 = np.random.default_rng(1).standard_normal(16000 * 6).astype(np.float32) * 0.1
x44 = np.random.default_rng(1).standard_normal(44100 * 6).astype(np.float32) * 0.1
if which == 'dtln': m = B.Dtln(1); m.run(x16)
elif which == 'kara': m = B.Mdx('UVR_MDXNET_KARA.onnx', 6144, 2048, 4); m.run(x44)
elif which == 'kim': m = B.Mdx('Kim_Vocal_2.onnx', 7680, 3072, 4); m.run(x44)
elif which == 'kara1':
    m = B.Mdx('UVR_MDXNET_KARA.onnx', 6144, 2048, 1); t = time.perf_counter(); _, per = m.run(x44); print('1-thread s per 5.9 s segment', round(float(np.median(per)), 2))
print(which, 'baseline MB', round(base), 'peak MB', round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024), 'added MB', round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024 - base))
