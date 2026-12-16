# Dneth update 2026-12-16b (on top of 12-16a): compact Dneth Apartment summary bar on top; the locations back as side-by-side cards
# with the select/edit buttons at the top of each card; one-time order Royal, Toul Tom Pong, Heng Ly.
import sys,hashlib
p=sys.argv[1]
s=open(p,encoding='utf-8',newline='').read()
def cut(a_txt,b_txt,want,new):
    global s
    if s.count(a_txt)!=1: sys.exit('anchor count %d: %r'%(s.count(a_txt),a_txt[:50]))
    a=s.index(a_txt);b=s.index(b_txt,a)
    h=hashlib.sha256(s[a:b].encode('utf-8')).hexdigest()[:16]
    if h!=want: sys.exit('block differs from 12-16a (%s): %r'%(h,a_txt[:50]))
    s=s[:a]+new+s[b:]
JS=r'''/* 12-16b: owner request — Dneth Apartment (all locations) as a compact bar on top; locations as side-by-side cards, buttons at the top of each card */
const LCOL=['#2563eb','#0d9488','#7c3aed','#d97706','#db2777','#0891b2'];
/* one-time (per browser, only until 2026-12-23 so a later manual order is never undone) order requested by the owner on 2026-12-16: Royal, Toul Tom Pong, Heng Ly; afterwards ◀ ▶ work as before */
async function locOrder1216(){try{if(today()>'2026-12-23'||readOnly||(ME&&ME.loc)||localStorage.getItem('dn-locord-1216'))return;localStorage.setItem('dn-locord-1216','1');
 const L=locs(),k=l=>{const n=String(l.name||'').toLowerCase().replace(/\s+/g,'');return /royal/.test(n)?0:/toul|tompo?ung|tompong/.test(n)?1:/heng/.test(n)?2:3};
 if(L.filter(l=>k(l)<3).length<3)return;const W=[...L].sort((a,b)=>k(a)-k(b));if(W.every((l,i)=>l.id===L[i].id))return;await locReorder(W)}catch(e){}}
function vLocations(){
 const ls=locs(),un=Object.values(S.rooms).filter(r=>!r.locId||!S.locations[r.locId]).length,A=locStats('all'),m=curMonth();
 const canMove=!readOnly&&!(ME&&ME.loc)&&ls.length>1;setTimeout(locOrder1216,0);
 const occ=st=>st.rooms?Math.round(st.occ*100/st.rooms):0;
 const rates=l=>`⚡ ${l.elec!==''&&l.elec!=null?rateFmt(l.elec):rateFmt(S.cfg.elec)+' (លំនាំដើម)'}/គីឡូ · 💧 ${l.water!==''&&l.water!=null?rateFmt(l.water):rateFmt(S.cfg.water)+' (លំនាំដើម)'}/គីប`;
 const hero=()=>{const st=A,t=allTime('all'),on=curLoc==='all',R=locROI('all'),o=occ(st);
 const k=(lab,val,cls,sub)=>`<div class="dl-k"><span>${lab}</span><b class="${cls||''}">${val}</b>${sub?`<small>${sub}</small>`:''}</div>`;
 return `<section class="dl-hero${on?' on':''}"><div class="dl-hh"><div class="dl-ht"><span class="dl-hi">★</span><div><h2>${esc(BRAND())} <span class="chip dl-tag">សរុបរួមគ្រប់ទីតាំង</span>${on?' <span class="chip ok dl-on">✓ កំពុងប្រើ</span>':''}</h2><small>ផ្ទាំងរួម — សរុបទិន្នន័យពី ${ls.length} ទីតាំង</small></div></div>
 <div class="dl-act">${on?'':`<button class="btn p s" data-act="pickLoc" data-id="all">ជ្រើសយក</button>`}<button type="button" class="btn s" data-act="repAll" data-id="all">📊 របាយការណ៍សរុប</button></div></div>
 <div class="dl-ks">${k('បន្ទប់សរុប',st.rooms,'',`ជួល ${st.occ} · ទំនេរ ${st.free}`)}<div class="dl-k"><span>អត្រាជួល</span><b>${o}%</b><i class="dl-bar"><i style="width:${o}%"></i></i></div>${k('ដល់ថ្ងៃបង់',st.due,st.due?'red':'')}${k('ចំណូលខែនេះ',usd(st.inc),'grn',mName(m))}${k('ចំណាយខែនេះ',usd(st.exp),'')}${k('ប្រាក់ជំពាក់',usd(st.debt),st.debt>0.004?'red':'')}${k('ចំណេញសុទ្ធសរុប',usd(t.net),t.net<0?'red':'grn',t.since?'តាំងពី '+fdate(t.since):'')}${R.cost>0?`<div class="dl-k"><span>រកដើមទុនវិញ</span><b class="${R.done?'grn':''}">${R.done?'✓ គ្រប់ហើយ':pctTxt(R.rec)}</b><i class="dl-bar g"><i style="width:${Math.max(0,Math.min(100,R.rec*100))}%"></i></i></div>`:''}</div></section>`};
 const card=(l,i)=>{const id=l.id,st=locStats(id),t=allTime(id),on=curLoc===id,o=occ(st),sub=[l.address,l.phone].filter(Boolean).join(' · ')||'—';
 return `<div class="lcard dl-card${on?' on':''}" style="--lc:${LCOL[i%LCOL.length]}">
 <div class="dl-ch"><div class="dl-ct"><span class="dl-n">${i+1}</span><div><h2>${esc(l.name)}</h2>${on?'<span class="chip ok dl-on">✓ កំពុងប្រើ</span>':''}</div></div><small class="dl-ad">${esc(sub)}</small>
 <div class="dl-act">${on?'<button class="btn s" disabled>✓ កំពុងប្រើ</button>':`<button class="btn p s" data-act="pickLoc" data-id="${id}">ជ្រើសយក</button>`}${!readOnly?`<button class="btn s" data-act="locEdit" data-id="${id}">✏️ កែ</button>`:''}${canMove?`<span class="gap"></span><button class="btn s dl-mv" data-act="locMove" data-id="${id}|-1" title="ផ្លាស់ទៅមុខ" aria-label="ផ្លាស់ទៅមុខ"${ls[0].id===id?' disabled':''}>◀</button><button class="btn s dl-mv" data-act="locMove" data-id="${id}|1" title="ផ្លាស់ទៅក្រោយ" aria-label="ផ្លាស់ទៅក្រោយ"${ls[ls.length-1].id===id?' disabled':''}>▶</button>`:''}</div></div>
 <div class="dl-cb"><div class="lst"><div><b>${st.rooms}</b><span>បន្ទប់សរុប</span></div><div><b>${st.occ}</b><span>កំពុងជួល</span></div><div title="${st.resv?'ភ្ញៀវកក់ '+st.resv:''}${st.off?' · បិទ '+st.off:''}"><b>${st.free}</b><span>ទំនេរ</span></div><div class="${st.due?'dl-due':''}"><b class="${st.due?'red':''}">${st.due}</b><span>ដល់ថ្ងៃបង់</span></div></div>
 <div class="dl-occ"><span class="mut">អត្រាជួល</span><b>${o}%</b></div><i class="dl-bar c"><i style="width:${o}%"></i></i>
 <div class="dl-sec"><div class="dl-sh"><span>📅 ខែនេះ</span><small class="mut">${mName(m)}</small></div><div class="li"><span class="mut">ចំណូល</span><b class="grn">${usd(st.inc)}</b></div><div class="li"><span class="mut">ចំណាយ</span><b>${usd(st.exp)}</b></div><div class="li"><span class="mut">ប្រាក់ជំពាក់</span><b class="${st.debt>0.004?'red':''}">${usd(st.debt)}</b></div></div>
 <div class="lat dl-sec"><div class="lath"><span>📈 សរុបតាំងពីចាប់ផ្តើម</span><small class="mut">${t.since?fdate(t.since)+' – ថ្ងៃនេះ':'មិនទាន់មានទិន្នន័យ'}</small></div><div class="li"><span class="mut">ចំណូលសរុប</span><b class="grn">${usd(t.inc)}</b></div><div class="li"><span class="mut">ចំណាយសរុប</span><b>${usd(t.exp)}</b></div><div class="li"><span class="mut">ចំណេញសុទ្ធ</span><b class="${t.net<0?'red':''}">${usd(t.net)}</b></div>${roiCard(id,false)}<button type="button" class="btn s" data-act="repAll" data-id="${id}">📊 របាយការណ៍សរុប</button></div>
 <p class="dl-rt mut">${rates(l)}</p></div></div>`};
 return `<div class="head"><div><h1>ទីតាំងជួល (${ls.length})</h1><p>សូមជ្រើសរើសទីតាំងសម្រាប់គ្រប់គ្រង។ ទីតាំងនីមួយៗមានតម្លៃទឹក អគ្គិសនីផ្ទាល់ខ្លួន។</p></div>${readOnly||(ME&&ME.loc)?'':'<button class="btn p" data-act="locEdit">＋ បង្កើតទីតាំងថ្មី</button>'}</div>
 ${un&&ls.length?`<div class="carry" style="margin-bottom:16px">មាន ${un} បន្ទប់មិនទាន់កំណត់ទីតាំង។ ${readOnly?'':'<button class="btn s" data-act="assignLoc">ដាក់ទៅទីតាំង…</button>'}</div>`:''}
 ${ME&&ME.loc?'':hero()}<div class="lgrid dl-grid">${ls.map(card).join('')}</div>`;
}
'''
CSS=r'''/* 12-16b: locations page — compact summary bar + cards */
.dl-hero{position:relative;background:linear-gradient(120deg,color-mix(in srgb,var(--br) 10%,var(--card)),var(--card) 55%);border:1px solid color-mix(in srgb,var(--br) 30%,var(--line));border-radius:16px;box-shadow:var(--sh);padding:12px 16px 12px 20px;margin-bottom:18px;overflow:hidden}
.dl-hero::before{content:"";position:absolute;left:0;top:0;bottom:0;width:5px;background:var(--br)}
.dl-hh{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px 12px;margin-bottom:10px}
.dl-ht{display:flex;align-items:center;gap:10px;min-width:0}
.dl-ht h2{font-size:18px;margin:0;line-height:1.3}
.dl-ht small{display:block;color:var(--mut);font-size:12.5px}
.dl-hi{flex:none;display:grid;place-items:center;width:34px;height:34px;border-radius:10px;background:var(--br);color:#fff;font-size:17px}
.dl-tag{background:color-mix(in srgb,var(--br) 14%,transparent);color:var(--br);font-size:11.5px;vertical-align:middle}
.dl-on{font-size:11.5px;vertical-align:middle}
.dl-act{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.dl-act .btn{min-height:36px}
.dl-ks{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
@media(min-width:1400px){.dl-ks{grid-template-columns:repeat(8,minmax(0,1fr))}}
.dl-k{background:var(--pan);border-radius:10px;padding:7px 10px;min-width:0}
.dl-k span{display:block;font-size:12px;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dl-k b{display:block;font-size:16px;font-variant-numeric:tabular-nums;white-space:nowrap}
.dl-k small{display:block;font-size:11px;color:var(--mut);white-space:nowrap}
.dl-bar{display:block;height:5px;border-radius:99px;background:light-dark(#e2e5ea,#2a313c);overflow:hidden;margin-top:5px}
.dl-bar>i{display:block;height:100%;border-radius:99px;background:var(--br)}
.dl-bar.g>i{background:#16a34a}
.dl-bar.c{height:7px;margin:0 0 12px}.dl-bar.c>i{background:var(--lc)}
.dl-grid{grid-template-columns:repeat(auto-fill,minmax(290px,1fr));align-items:start}
.lcard.dl-card{padding:0;border-top:0;overflow:hidden;border-radius:16px}
.dl-card.on{box-shadow:0 0 0 2px color-mix(in srgb,var(--lc) 55%,transparent),var(--sh)}
.dl-ch{padding:14px 16px 12px;background:linear-gradient(180deg,color-mix(in srgb,var(--lc) 12%,var(--card)),var(--card));border-top:5px solid var(--lc);border-bottom:1px solid var(--line)}
.dl-ct{display:flex;align-items:center;gap:10px}
.dl-ct h2{font-size:18px;margin:0;line-height:1.3}
.dl-n{flex:none;display:grid;place-items:center;width:30px;height:30px;border-radius:9px;background:var(--lc);color:#fff;font-weight:800;font-size:15px}
.dl-ad{display:block;color:var(--mut);font-size:12.5px;margin:6px 0 10px;min-height:2.6em;line-height:1.4}
.dl-ch .dl-act .btn.p,.dl-ch .dl-act .btn[disabled]:not(.dl-mv){flex:1}
.dl-ch .dl-act .btn[disabled]:not(.dl-mv){opacity:1;color:var(--ok);background:color-mix(in srgb,var(--ok) 10%,var(--card));border-color:color-mix(in srgb,var(--ok) 35%,var(--line));cursor:default}
.dl-mv{min-width:36px;padding:4px 8px}
.dl-cb{padding:12px 16px 14px}
.dl-cb .lst{margin:0 0 10px}
.dl-cb .lst .dl-due{background:light-dark(#fef2f2,#2a1717)}
.dl-occ{display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px}
.dl-sec{margin-top:10px}
.dl-sh{display:flex;justify-content:space-between;align-items:baseline;font-weight:700;font-size:14px;margin-bottom:2px}
.dl-sec .li{padding:5px 0;border-top:1px dashed var(--line)}
.dl-sec .li b{font-variant-numeric:tabular-nums}
.dl-cb .lat{padding:10px 12px}
.dl-cb .lat .li:first-of-type,.dl-sh+.li{border-top:0}
.dl-rt{font-size:12.5px;margin:10px 0 0}
@media(max-width:700px){.dl-hero{padding:12px 12px 12px 16px}.dl-ks{grid-template-columns:repeat(2,minmax(0,1fr))}.dl-hh .dl-act{width:100%}.dl-hh .dl-act .btn{flex:1}}
'''
cut('/* 12-16a: owner request','/* ---------- deposits, documents, history ---------- */','f025debccafc9976',JS)
cut('/* 12-16a: locations page rows */','</style>','693821e6967608e1',CSS)
open(p,'w',encoding='utf-8',newline='').write(s)
print('patched ok', len(s.encode('utf-8')))
