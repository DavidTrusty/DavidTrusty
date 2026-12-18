import json, sys, os, glob, re, unicodedata
import torch, numpy as np, soundfile as sf, soxr
from transformers import Wav2Vec2ForCTC, AutoProcessor
torch.set_num_threads(4)
P=AutoProcessor.from_pretrained('models/mms-asr', target_lang='khm')
M=Wav2Vec2ForCTC.from_pretrained('models/mms-asr', target_lang='khm', ignore_mismatched_sizes=True).eval()
S={s['id']:s['text'] for f in ('bench/sentences.json','bench/fleurs30.json') for s in json.load(open(f,encoding='utf-8'))}
def norm(t):  # compare Khmer letters only: no spaces, punctuation or digits (the ASR spells numbers out)
    t=unicodedata.normalize('NFC',t); return ''.join(c for c in t if '\u1780'<=c<='\u17D3')
def cer(ref,hyp):
    r,h=norm(ref),norm(hyp); d=list(range(len(h)+1))
    for i in range(1,len(r)+1):
        p=d[:]; d[0]=i
        for j in range(1,len(h)+1): d[j]=min(p[j]+1,d[j-1]+1,p[j-1]+(r[i-1]!=h[j-1]))
    return d[len(h)]/max(1,len(r))
out={}
for d in sys.argv[1:]:
  rows=[]
  for f in sorted(glob.glob(d+'/*.wav')):
    sid=re.sub(r'^.*?_((?:everyday|news|movie|formal)\d|f\d+)\.wav$',r'\1',os.path.basename(f))
    a,sr=sf.read(f,dtype='float32')
    if a.ndim>1: a=a.mean(1)
    if sr!=16000: a=soxr.resample(a,sr,16000)
    with torch.no_grad(): ids=M(**P(a,sampling_rate=16000,return_tensors='pt')).logits.argmax(-1)[0]
    hyp=P.decode(ids); rows.append({'file':os.path.basename(f),'id':sid,'cer':round(cer(S[sid],hyp),3),'hyp':hyp})
  out[d]=rows; print(d, 'mean CER', round(sum(x['cer'] for x in rows)/len(rows),3), 'n', len(rows), flush=True)
json.dump(out, open('bench/cer.json','w',encoding='utf-8'), ensure_ascii=False, indent=1)
