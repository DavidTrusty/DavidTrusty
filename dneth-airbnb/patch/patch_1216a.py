# Dneth update 2026-12-16a: locations page redesigned as full-width rows.
# Dneth Apartment (all-locations summary) is a highlighted row on top; each location below is one row.
import sys
p=sys.argv[1]
s=open(p,encoding='utf-8',newline='').read()
a=s.index('function vLocations(){');b=s.index('/* ---------- deposits, documents, history ---------- */')
if s.count('function vLocations(){')!=1: sys.exit('vLocations count')
import hashlib
if hashlib.sha256(s[a:b].encode('utf-8')).hexdigest()[:16]!='98cc9a6e8fb01a81': sys.exit('vLocations on this site differs from the 12-10a/12-15 version; stop and re-check')
NEW=r'''/* 12-16a: owner request — locations page as rows: the all-locations summary (brand) on top, then one row per location in the saved order */
const LCOL=['#2563eb','#0d9488','#7c3aed','#d97706','#db2777','#0891b2'];
function vLocations(){
 const ls=locs(),un=Object.values(S.rooms).filter(r=>!r.locId||!S.locations[r.locId]).length,A=locStats('all'),m=curMonth();
 const canMove=!readOnly&&!(ME&&ME.loc)&&ls.length>1;
 const row=(id,name,sub,st,l,i)=>{const hero=id==='all',on=curLoc===id,t=allTime(id),occ=st.rooms?Math.round(st.occ*100/st.rooms):0,mn=r2(st.inc-st.exp),roi=roiCard(id,false);
 return `<section class="locrow${hero?' hero':''}${on?' on':''}" style="--lc:${hero?'var(--br)':LCOL[i%LCOL.length]}">
 <div class="lrh"><div class="lrt"><span class="lrn">${hero?'★':i+1}</span><div><h2>${esc(name)}${hero?' <span class="chip lrtag">សរុបរួមគ្រប់ទីតាំង</span>':''}${on?' <span class="chip ok lron">✓ កំពុងប្រើ</span>':''}</h2><small>${esc(sub)}</small></div></div>
 <div class="lra">${on?'':`<button class="btn p" data-act="pickLoc" data-id="${id}">ជ្រើសយក</button>`}${l&&!readOnly?`<button class="btn" data-act="locEdit" data-id="${id}">✏️ កែ</button>`:''}${l&&canMove?`<button class="btn s" data-act="locMove" data-id="${id}|-1" title="ផ្លាស់ឡើងលើ" aria-label="ផ្លាស់ឡើងលើ"${ls[0].id===id?' disabled':''}>▲</button><button class="btn s" data-act="locMove" data-id="${id}|1" title="ផ្លាស់ចុះក្រោម" aria-label="ផ្លាស់ចុះក្រោម"${ls[ls.length-1].id===id?' disabled':''}>▼</button>`:''}</div></div>
 <div class="lrb">
 <div class="lrp"><div class="lrk">🏠 បន្ទប់</div><div class="lst"><div><b>${st.rooms}</b><span>បន្ទប់សរុប</span></div><div><b>${st.occ}</b><span>កំពុងជួល</span></div><div title="${st.resv?'ភ្ញៀវកក់ '+st.resv:''}${st.off?' · បិទ '+st.off:''}"><b>${st.free}</b><span>ទំនេរ</span></div><div class="${st.due?'lrdue':''}"><b class="${st.due?'red':''}">${st.due}</b><span>ដល់ថ្ងៃបង់</span></div></div>
 <div class="locc"><span class="mut">អត្រាជួល</span><b>${occ}%</b></div><div class="bprog"><i style="width:${occ}%"></i></div></div>
 <div class="lrp"><div class="lrk">📅 ខែនេះ <small class="mut">${mName(m)}</small></div><div class="li"><span class="mut">ចំណូល</span><b class="grn">${usd(st.inc)}</b></div><div class="li"><span class="mut">ចំណាយ</span><b>${usd(st.exp)}</b></div><div class="li"><span class="mut">ចំណេញខែនេះ</span><b class="${mn<0?'red':'grn'}">${usd(mn)}</b></div><div class="li lrdebt"><span class="mut">ប្រាក់ជំពាក់</span><b class="${st.debt>0.004?'red':''}">${usd(st.debt)}</b></div></div>
 <div class="lrp"><div class="lrk">📈 សរុបតាំងពីចាប់ផ្តើម <small class="mut">${t.since?fdate(t.since)+' – ថ្ងៃនេះ':'មិនទាន់មានទិន្នន័យ'}</small></div><div class="li"><span class="mut">ចំណូលសរុប</span><b class="grn">${usd(t.inc)}</b></div><div class="li"><span class="mut">ចំណាយសរុប</span><b>${usd(t.exp)}</b></div><div class="li"><span class="mut">ចំណេញសុទ្ធ</span><b class="${t.net<0?'red':''}">${usd(t.net)}</b></div><button type="button" class="btn s lrrep" data-act="repAll" data-id="${id}">📊 របាយការណ៍សរុប</button></div>
 ${roi?`<div class="lrp lrroi">${roi}</div>`:''}
 </div>
 ${l?`<div class="lrf mut">⚡ អគ្គិសនី ${l.elec!==''&&l.elec!=null?rateFmt(l.elec):rateFmt(S.cfg.elec)+' (លំនាំដើម)'}/គីឡូ · 💧 ទឹក ${l.water!==''&&l.water!=null?rateFmt(l.water):rateFmt(S.cfg.water)+' (លំនាំដើម)'}/គីប</div>`:''}
 </section>`};
 return `<div class="head"><div><h1>ទីតាំងជួល (${ls.length})</h1><p>សូមជ្រើសរើសទីតាំងសម្រាប់គ្រប់គ្រង។ ទីតាំងនីមួយៗមានតម្លៃទឹក អគ្គិសនីផ្ទាល់ខ្លួន។</p></div>${readOnly||(ME&&ME.loc)?'':'<button class="btn p" data-act="locEdit">＋ បង្កើតទីតាំងថ្មី</button>'}</div>
 ${un&&ls.length?`<div class="carry" style="margin-bottom:16px">មាន ${un} បន្ទប់មិនទាន់កំណត់ទីតាំង។ ${readOnly?'':'<button class="btn s" data-act="assignLoc">ដាក់ទៅទីតាំង…</button>'}</div>`:''}
 <div class="locrows">${ME&&ME.loc?'':row('all',BRAND(),'ផ្ទាំងរួម — សរុបទិន្នន័យពីគ្រប់ទីតាំង (មិនមានបន្ទប់ផ្ទាល់)',A,null,0)}${ls.map((l,i)=>row(l.id,l.name,[l.address,l.phone].filter(Boolean).join(' · ')||'—',locStats(l.id),l,i)).join('')}</div>`;
}
'''
s=s[:a]+NEW+s[b:]
CSS_A='#mf .lsmiss{outline:2px solid #e5484d;outline-offset:1px;background:rgba(229,72,77,.08)}\n</style>'
CSS=r'''#mf .lsmiss{outline:2px solid #e5484d;outline-offset:1px;background:rgba(229,72,77,.08)}
/* 12-16a: locations page rows */
.locrows{display:grid;gap:18px}
.locrow{position:relative;background:var(--card);border:1px solid var(--line);border-radius:18px;box-shadow:var(--sh);padding:18px 20px 16px 26px;overflow:hidden}
.locrow::before{content:"";position:absolute;left:0;top:0;bottom:0;width:6px;background:var(--lc)}
.locrow.on{box-shadow:0 0 0 2px color-mix(in srgb,var(--lc) 55%,transparent),var(--sh)}
.lrh{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px}
.lrt{display:flex;align-items:center;gap:14px;min-width:0;flex:1 1 320px}
.lrt h2{font-size:20px;margin:0;line-height:1.35}
.lrt small{display:block;color:var(--mut);font-size:13.5px;margin-top:2px}
.lrn{flex:none;display:grid;place-items:center;width:42px;height:42px;border-radius:12px;font-weight:800;font-size:18px;color:#fff;background:var(--lc)}
.lrtag{background:color-mix(in srgb,var(--br) 14%,transparent);color:var(--br);font-size:12px;vertical-align:middle}
.lron{font-size:12px;vertical-align:middle}
.lra{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.lra .btn{min-height:40px}
.lrb{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px}
.lrp{background:var(--pan);border-radius:14px;padding:12px 14px;min-width:0}
.lrk{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-weight:700;font-size:14.5px;margin-bottom:6px}
.lrk small{font-weight:400;font-size:12.5px}
.lrp .li{padding:5px 0;border-top:1px dashed var(--line)}
.lrp .li:first-of-type{border-top:0}
.lrp .li b{font-variant-numeric:tabular-nums}
.lrp .lst{margin:4px 0 10px}
.lrp .lst div{background:var(--card)}
.lrp .lst .lrdue{background:light-dark(#fef2f2,#2a1717)}
.locc{display:flex;justify-content:space-between;font-size:13.5px;margin-bottom:5px}
.lrp .bprog{height:8px;border-radius:99px;background:light-dark(#e5e7eb,#2a313c);overflow:hidden}
.lrp .bprog i{display:block;height:100%;background:var(--lc);border-radius:99px}
.lrrep{width:100%;margin-top:8px;background:var(--card)}
.lrroi{grid-column:1/-1}
.lrroi .roi{margin:0;padding:0;border:0;background:none;display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));column-gap:18px}
.lrroi .roi .roih,.lrroi .roi .bprog{grid-column:1/-1}
.lrroi .roi .roih{font-weight:700;font-size:14.5px}
.lrroi .roi .li{border-top:0;flex-direction:column;align-items:flex-start;justify-content:space-between;gap:2px;padding:6px 0}
.lrroi .roi .li b{font-size:16px}
.lrroi .roi .bprog i{background:#16a34a}
.lrf{margin-top:12px;font-size:13px}
.locrow.hero{background:linear-gradient(135deg,color-mix(in srgb,var(--br) 9%,var(--card)),var(--card) 60%);border-color:color-mix(in srgb,var(--br) 35%,var(--line))}
.locrow.hero::before{width:8px}
.locrow.hero .lrt h2{font-size:22px}
.locrow.hero .lrn{width:48px;height:48px;font-size:22px}
@media(max-width:700px){.locrow{padding:14px 14px 14px 20px}.lra{width:100%}.lra .btn.p{flex:1}.lrb{grid-template-columns:1fr}}
</style>'''
if s.count(CSS_A)!=1: sys.exit('css anchor')
s=s.replace(CSS_A,CSS)
open(p,'w',encoding='utf-8',newline='').write(s)
print('patched ok', len(s.encode('utf-8')))
