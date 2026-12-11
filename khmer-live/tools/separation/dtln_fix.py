import json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import bench as B
d = B.Dtln(1)
text_en = 'Where were you last night? I waited for you at the station until the last train left. Please tell me the truth this time.'
text_zh = '你昨天晚上去哪里了？我在车站等你等到最后一班车开走。这次请你告诉我实话。'
out = []
for name, v, text in [('en-male', 'en+m3', text_en), ('en-female', 'en+f3', text_en), ('zh-male', 'cmn', text_zh), ('zh-female', 'cmn+f2', text_zh)]:
    sp = B.espeak(text, v, 16000)
    for snr in (0, -6):
        for mel in (False, True):
            m = B.mix(sp, B.music(len(sp), 16000, mel), snr)
            c0 = time.process_time(); y, per = d.run(m); cpu = time.process_time() - c0
            y = y[384:]  # the block buffer delays the output by 512 - 128 samples (24 ms)
            r = {'speech': name, 'snr': snr, 'mel': mel, 'mix': round(B.si_sdr(m, sp), 2), 'dtln': round(B.si_sdr(y, sp), 2), 'rtf_cpu': round(cpu / (len(sp) / 16000), 3),
                 'block_ms_median': round(1000 * float(np.median(per)), 3), 'block_ms_p99': round(1000 * float(np.percentile(per, 99)), 3)}
            # clean speech alone through DTLN: how much it damages speech without any music
            out.append(r); print(json.dumps(r), flush=True)
    yc, _ = d.run(sp); print(json.dumps({'speech': name, 'clean_through_dtln_si_sdr': round(B.si_sdr(yc[384:], sp), 2)}), flush=True)
json.dump(out, open('dtln_results.json', 'w'), indent=1)
