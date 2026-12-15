# Dneth update 2026-12-15b: on the unpaid / part-paid invoices tab only, sort by payment date (period start), earliest first.
import sys
p=sys.argv[1]
s=open(p,encoding='utf-8',newline='').read()
R=[
("function billList(){const q=bQ.trim().toLowerCase();",
 "/* 12-15b: owner rule — on the «មិនទាន់បង់ · បង់ខ្លះ» tab only, invoices are listed by payment date (period start), earliest first; other tabs keep room order */\nconst bDueKey=b=>{const s=S.stays[b.stayId];return (b.kind==='monthly'&&s&&(s.billStart||s.checkIn)?dueDate(s,b.month):s&&s.kind==='daily'?s.checkIn:'')||b.month+'-01'};\nfunction billList(){const q=bQ.trim().toLowerCase();"),
(".toLowerCase().includes(q)).sort((a,b)=>byRoomNo(S.rooms[a.roomId]||{},S.rooms[b.roomId]||{}))}",
 ".toLowerCase().includes(q)).sort((a,b)=>(bF==='due'?bDueKey(a).localeCompare(bDueKey(b)):0)||byRoomNo(S.rooms[a.roomId]||{},S.rooms[b.roomId]||{}))}"),
]
for a,b in R:
    c=s.count(a)
    if c!=1: sys.exit('anchor count %d: %r'%(c,a[:60]))
    s=s.replace(a,b)
open(p,'w',encoding='utf-8',newline='').write(s)
print('patched ok', len(s.encode('utf-8')))
