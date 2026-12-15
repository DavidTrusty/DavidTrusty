# Dneth update 2026-12-15a: rooms whose contract has ended are still listed for invoicing; only a note is added.
import sys
p=sys.argv[1]
s=open(p,encoding='utf-8',newline='').read()
R=[
("const nd=nextDue(st);if(st.planEnd&&nd>=st.planEnd)return {s:'ok',d:nd,n:99};\n const n=diffDays(today(),nd);return {s:n<0?'over':n<=3?'soon':'ok',d:nd,n};",
 "/* 12-15a: owner rule — a room whose contract has ended (or ends before the next due day) is billed as normal; only a note is shown, many tenants stay on */\n const nd=nextDue(st),ce=st.planEnd&&nd>=st.planEnd?st.planEnd:'';\n const n=diffDays(today(),nd);return {s:n<0?'over':n<=3?'soon':'ok',d:nd,n,ce};"),
("${dBadge(s.id)}${s.mtrDraft&&s.mtrDraft.m===nextDueMonth(s)",
 "${dBadge(s.id)}${ds.ce?`<span class=\"dbadge\" style=\"background:#fdf0e1;color:#b45309;border-color:#f5c98f\" title=\"កិច្ចសន្យាផុត — សូមបញ្ជាក់ជាមួយភ្ញៀវថានៅបន្ត ឬចាកចេញ\">⚠ ផុតកិច្ចសន្យា ${fdate(ds.ce)} · សូមបញ្ជាក់នៅបន្ត</span>`:''}${s.mtrDraft&&s.mtrDraft.m===nextDueMonth(s)"),
("const tip=s?s.name+' · '+KIND[s.kind]+(hot?' · '+dueText(ds)+' '+fdate(ds.d):'')",
 "const tip=s?s.name+' · '+KIND[s.kind]+(hot?' · '+dueText(ds)+' '+fdate(ds.d)+(ds.ce?' · ⚠ ផុតកិច្ចសន្យា '+fdate(ds.ce):''):'')"),
]
for a,b in R:
    c=s.count(a)
    if c!=1: sys.exit('anchor count %d: %r'%(c,a[:60]))
    s=s.replace(a,b)
open(p,'w',encoding='utf-8',newline='').write(s)
print('patched ok', len(s.encode('utf-8')))
