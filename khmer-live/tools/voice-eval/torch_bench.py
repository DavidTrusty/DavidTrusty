import json, sys, time, os, resource
import torch, numpy as np, soundfile as sf
which=sys.argv[1]; out=sys.argv[2]; threads=int(sys.argv[3]); torch.set_num_threads(threads)
os.makedirs(out, exist_ok=True)
S=json.load(open(os.path.join(os.path.dirname(__file__),os.environ.get('SENT','sentences.json')),encoding='utf-8'))
t=time.perf_counter()
if which=='mms':
  from transformers import VitsModel, AutoTokenizer
  m=VitsModel.from_pretrained(sys.argv[4]).eval(); tok=AutoTokenizer.from_pretrained(sys.argv[4]); sr=m.config.sampling_rate
  def syn(text, spk):
    torch.manual_seed(0)
    with torch.no_grad(): return m(**tok(text, return_tensors='pt')).waveform.squeeze().numpy()
  voices=[0]
else:
  sys.path.insert(0, sys.argv[5]); from khmer_vits.inference import load_generator, synthesize
  net_g, hp, tokenizer, speakers = load_generator(sys.argv[4], device='cpu'); sr=hp['sample_rate']
  print('speakers', speakers, file=sys.stderr)
  def syn(text, spk):
    with torch.no_grad(): return synthesize(net_g, tokenizer, hp, text, speaker=spk, noise_scale=0.667, noise_scale_w=0.8, length_scale=1.0)
  voices=[speakers.index(x) for x in sys.argv[6].split(',')]
load=time.perf_counter()-t
res=[]
for spk in voices:
  for s in S:
    t0=time.perf_counter(); a=np.asarray(syn(s['text'], spk)).squeeze(); dt=time.perf_counter()-t0
    dur=len(a)/sr; sf.write(f"{out}/{spk}_{s['id']}.wav", a, sr)
    res.append({'voice':spk,'id':s['id'],'synth_s':round(dt,3),'audio_s':round(dur,2),'rtf':round(dt/dur,3)})
print(json.dumps({'model':which,'threads':threads,'sr':sr,'load_s':round(load,2),'peak_rss_mb':round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024),'rows':res}))
