import json, sys, time, os, resource
import numpy as np, onnxruntime as ort, soundfile as sf
from zio.text.normalize import normalize
from zio.text.segment import segment
M=sys.argv[1]; out=sys.argv[2]; threads=int(sys.argv[3]); voices=sys.argv[4].split(',')
os.makedirs(out, exist_ok=True)
v=json.load(open(f'{M}/vocab.json',encoding='utf-8'))
so=ort.SessionOptions(); so.intra_op_num_threads=threads; so.inter_op_num_threads=1
t=time.perf_counter(); sess=ort.InferenceSession(f'{M}/zio-tts.onnx', so, providers=['CPUExecutionProvider']); load=time.perf_counter()-t
res=[]
for voice in voices:
  for s in json.load(open(os.path.join(os.path.dirname(__file__),os.environ.get('SENT','sentences.json')),encoding='utf-8')):
    t0=time.perf_counter()
    chars=[v['char_to_id'][c] for c in segment(normalize(s['text'])).lower() if c in v['char_to_id']]
    ids=[v['blank_id']]*(2*len(chars)+1); ids[1::2]=chars
    x=np.array([ids],dtype=np.int64)
    feed={'input':x,'input_lengths':np.array([x.shape[1]],dtype=np.int64),'scales':np.array([0.667,1.0,0.8],dtype=np.float32),'sid':np.array([v['voices'][voice]],dtype=np.int64)}
    a=sess.run(None,feed)[0].squeeze(); dt=time.perf_counter()-t0
    dur=len(a)/v['sample_rate']; sf.write(f"{out}/{voice}_{s['id']}.wav",a,v['sample_rate'])
    res.append({'voice':voice,'id':s['id'],'synth_s':round(dt,3),'audio_s':round(dur,2),'rtf':round(dt/dur,3)})
print(json.dumps({'model':'zio','threads':threads,'load_s':round(load,2),'peak_rss_mb':round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024),'rows':res}))
