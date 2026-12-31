'use strict';
const TYPES = { expense:'支出', income:'收入', refund:'退款', transfer:'内部转账' };
const REVERSE_TYPES = Object.fromEntries(Object.entries(TYPES).map(([k,v])=>[v,k]));
const TAX = window.VascontaTax;
const TAX_CATEGORIES=Object.keys(TAX.RATES);
const CATEGORIES = {
  expense:TAX_CATEGORIES,
  income:['工资','奖金','兼职','利息','其他收入'],
  refund:TAX_CATEGORIES,
  transfer:['内部转账']
};
const $ = id => document.getElementById(id);
const money = cents => '¥' + (cents/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const iso = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const plusDays = (d,days)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+days);
const monday = d=>plusDays(d,(d.getDay()+6)%7*-1);
const signCents = r=>r.txnType==='expense'?r.amountCents:r.txnType==='refund'?-r.amountCents:0;
function parseMoney(raw){ const s=String(raw).trim().replace(/[¥￥,，\s]/g,'');if(!/^\d+(\.\d{1,2})?$/.test(s))throw Error('金额需为大于0、最多两位小数的数字。');const [a,b='']=s.split('.');const c=Number(a)*100+Number((b+'00').slice(0,2));if(!Number.isSafeInteger(c)||c<=0||c>1e12)throw Error('金额不符合要求，请重新检查。');return c; }
function parseDay(s){ if(!/^\d{4}-\d{2}-\d{2}$/.test(s))throw Error('日期格式应为 YYYY-MM-DD。');let d=new Date(s+'T12:00:00');if(Number.isNaN(d.getTime())||iso(d)!==s)throw Error('交易日期不正确。');return s; }
function uniqueId(){return globalThis.crypto?.randomUUID?.() || 'mobile-'+Date.now()+'-'+Math.random().toString(36).slice(2);}
let database, records=[], currentType='expense', editingUid=null, pendingCsv=null;
function openDatabase(){return new Promise((resolve,reject)=>{ const request=indexedDB.open('MyLedgerMobile',2);request.onupgradeneeded=()=>{const db=request.result; if(!db.objectStoreNames.contains('transactions')){const store=db.createObjectStore('transactions',{keyPath:'uid'});store.createIndex('byDate','txnDate');}if(!db.objectStoreNames.contains('syncOps'))db.createObjectStore('syncOps',{keyPath:'uid'});};request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error); });}
function databaseAction(mode,cb){return new Promise((resolve,reject)=>{const tx=database.transaction('transactions',mode);const store=tx.objectStore('transactions');let result;tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('数据库操作取消'));try{result=cb(store);}catch(e){tx.abort();reject(e);} });}
const cloudOwner = ()=>localStorage.getItem('myledger-cloud-owner') || '';
async function recordMutation(record, deleted=false){
  const owner=cloudOwner();
  return new Promise((resolve,reject)=>{
    const tx=database.transaction(['transactions','syncOps'],'readwrite');
    const rows=tx.objectStore('transactions'),ops=tx.objectStore('syncOps');
    if(deleted)rows.delete(record.uid);else rows.put(record);
    if(owner && (!record.cloudOwner || record.cloudOwner===owner))ops.put({uid:record.uid,owner,kind:deleted?'delete':'upsert',changedAt:new Date().toISOString(),payload:deleted?null:record});
    tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
  });
}
async function readOps(){return new Promise((resolve,reject)=>{const req=database.transaction('syncOps','readonly').objectStore('syncOps').getAll();req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
async function dropOpIfSame(uid,changedAt){return new Promise((resolve,reject)=>{const tx=database.transaction('syncOps','readwrite'),store=tx.objectStore('syncOps');const req=store.get(uid);req.onsuccess=()=>{if(req.result?.changedAt===changedAt)store.delete(uid);};tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});}
async function queueHistory(owner){return new Promise((resolve,reject)=>{const tx=database.transaction('syncOps','readwrite'),store=tx.objectStore('syncOps');const timestamp=new Date().toISOString();for(const r of records){if(!r.cloudOwner || r.cloudOwner===owner)store.put({uid:r.uid,owner,kind:'upsert',changedAt:timestamp,payload:r});}tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});}
// A legacy cloud record can omit tax fields. Preserve known tax only when
// the taxable basis is identical; never guess tax for changed or exempt records.
function mergeCloudTax(old,remote){
  if(old && !Number.isSafeInteger(remote.taxCents) && Number.isSafeInteger(old.taxCents) &&
     ['txnDate','txnType','amountCents','category'].every(k=>old[k]===remote[k])){
    return {...remote,taxCents:old.taxCents,taxRatePct:Number.isFinite(old.taxRatePct)?old.taxRatePct:0};
  }
  return remote;
}
async function applyCloudDocs(owner,remoteList,authoritative){
  if(cloudOwner()!==owner)return;
  const remote=new Map(remoteList.map(r=>[r.uid,r]));
  await new Promise((resolve,reject)=>{
    const tx=database.transaction(['transactions','syncOps'],'readwrite');
    const rows=tx.objectStore('transactions'),ops=tx.objectStore('syncOps');
    const lr=rows.getAll(),pr=ops.getAll();
    let locals,pending;
    function apply(){
      if(!locals||!pending)return;
      if(cloudOwner()!==owner)return;
      const byId=new Map(locals.map(r=>[r.uid,r]));
      for(const r of remoteList){
        if(pending.has(r.uid))continue;
        const old=byId.get(r.uid);
        if(old && old.cloudOwner && old.cloudOwner!==owner)continue;
        const merged={...mergeCloudTax(old,r),cloudOwner:owner};
        rows.put(merged);
        if(authoritative&&!Number.isSafeInteger(r.taxCents)&&Number.isSafeInteger(merged.taxCents)){
          ops.put({uid:r.uid,owner,kind:'upsert',changedAt:new Date().toISOString(),payload:merged});
        }
      }
      if(authoritative)for(const r of locals){
        if(r.cloudOwner===owner&&!remote.has(r.uid)&&!pending.has(r.uid))rows.delete(r.uid);
      }
    }
    lr.onsuccess=()=>{locals=lr.result;apply();};
    pr.onsuccess=()=>{pending=new Set(pr.result.map(x=>x.uid));apply();};
    tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
  });
  await refresh();
}
window.MyLedgerBridge={
 getRecords:()=>records.map(r=>({...r})), readOps,dropOpIfSame,queueHistory,applyCloudDocs,refresh,
 cloudOwner,activateOwner:(uid)=>localStorage.setItem('myledger-cloud-owner',uid),
 clearOwner:()=>localStorage.removeItem('myledger-cloud-owner')
};
function notifyCloud(){window.dispatchEvent(new CustomEvent('myledger:changed'));}
async function refresh(){ const out=await new Promise((resolve,reject)=>{const tx=database.transaction('transactions','readonly');const req=tx.objectStore('transactions').getAll();req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});records=out.sort((a,b)=>b.txnDate.localeCompare(a.txnDate)||(b.createdAt||'').localeCompare(a.createdAt||''));renderAll();}
let toastTimer;
function toast(text){const node=$('toast');node.textContent=text;node.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>node.classList.remove('show'),3200);}
function shownRecords(){return [...records,...(window.VascontaReceivables?.historyRows()||[])].sort((a,b)=>b.txnDate.localeCompare(a.txnDate));}
function showView(view){document.querySelectorAll('.view').forEach(v=>v.classList.toggle('active',v.id===view));document.querySelectorAll('.bottom-nav button, .desktop-nav button').forEach(b=>{const selected=b.dataset.view===view;b.classList.toggle('active',selected);b.setAttribute('aria-current',selected?'page':'false');});window.MyLedgerAnalytics?.onViewChange?.(view);window.VascontaPool?.onViewChange?.(view);window.VascontaHousing?.onViewChange?.(view);window.VascontaReceivables?.onViewChange?.(view);window.scrollTo(0,0);}
function changeType(type){ $('legacyIncomeTab').hidden=type!=='income';currentType=type;document.querySelectorAll('.type-tab').forEach(b=>b.classList.toggle('selected',b.dataset.type===type));const selected=$('category').value;$('category').replaceChildren(...CATEGORIES[type].map(name=>{const opt=document.createElement('option');opt.textContent=name;return opt;}));if(CATEGORIES[type].includes(selected))$('category').value=selected;updateTaxPreview();}
function updateTaxPreview(){
  const node=$('taxPreview');if(!node)return;
  if(currentType!=='expense'){node.hidden=true;return;}
  node.hidden=false;
  const category=$('category').value;
  const rate=TAX.RATES[category]??0;
  const date=$('txnDate').value;
  const raw=$('amount').value.trim().replace(/[¥￥,，\s]/g,'');
  let cents=0;
  if(/^\d+(\.\d{1,2})?$/.test(raw)){
    const pieces=raw.split('.');cents=Number(pieces[0])*100+Number((pieces[1]||'').padEnd(2,'0'));
    if(!Number.isSafeInteger(cents)||cents<0)cents=0;
  }
  const exempt=editingUid && records.find(r=>r.uid===editingUid && !Object.prototype.hasOwnProperty.call(r,'taxCents'));
  const tax=exempt?0:TAX.calcTax('expense',category,cents,date);
  const beforeStart=String(date||'').slice(0,7)<TAX.startMonth();
  $('taxRatePreview').textContent=beforeStart?'12月1日起启用':exempt?'旧记录免税':`${rate}%`;
  $('taxAmountPreview').textContent=money(tax);
  // Before activation there is no simulated-budget usage at all; real spending still records normally.
  $('taxBudgetPreview').textContent=beforeStart?'尚未启用':money(cents+tax);
}
function updateDateDisplay(){const raw=$('txnDate').value;const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);$('txnDateDisplay').textContent=m?`${Number(m[1])}年${Number(m[2])}月${Number(m[3])}日`:'选择日期';}
function resetForm(){ editingUid=null;$('entryForm').reset();$('txnDate').value=iso(new Date());updateDateDisplay();changeType('expense');$('recordHeading').textContent='记一笔';$('saveButton').textContent='保存这笔记录';updateTaxPreview(); }
async function saveRecord(event){event.preventDefault(); try{const now=new Date().toISOString();const existing=records.find(r=>r.uid===editingUid);if(currentType==='income'&&existing?.txnType!=='income')throw Error('请通过应收账款确认及核销收入。');const txnDate=parseDay($('txnDate').value);const amountCents=parseMoney($('amount').value);const category=$('category').value;const payment=$('payment').value;const note=$('note').value.trim();if(!category||!payment)throw Error('请选择分类和支付方式。');const newRecord={uid:existing?.uid||uniqueId(),txnDate,txnType:currentType,amountCents,category,payment,note,createdAt:existing?.createdAt||now,updatedAt:now,sourceId:existing?.sourceId||''};const legacy=existing&&!Object.prototype.hasOwnProperty.call(existing,'taxCents');newRecord.taxCents=legacy?0:TAX.calcTax(currentType,category,amountCents,txnDate);newRecord.taxRatePct=currentType==='expense'&&!legacy&&txnDate.slice(0,7)>=TAX.startMonth()?(TAX.RATES[category]??0):0;const possible=records.find(r=>r.uid!==newRecord.uid&&r.txnDate===txnDate&&r.txnType===currentType&&r.amountCents===amountCents&&r.category===category);if(possible&&!confirm('已有日期、类型、金额和分类相同的记录。可能重复，仍要保存吗？'))return;await recordMutation(newRecord);notifyCloud();resetForm();await refresh();showView('history');toast(existing?'修改已保存':'已成功记账');}catch(err){alert('保存失败：'+err.message);}}
function editRecord(uid){const r=records.find(x=>x.uid===uid);if(!r)return;editingUid=uid;changeType(r.txnType);$('txnDate').value=r.txnDate;updateDateDisplay();$('amount').value=(r.amountCents/100).toFixed(2);$('category').value=r.category;if($('category').value!==r.category){const opt=new Option(r.category,r.category);$('category').append(opt);$('category').value=r.category;}$('payment').value=r.payment;$('note').value=r.note;$('recordHeading').textContent='修改记录';$('saveButton').textContent='保存修改';showView('record');updateTaxPreview();}
async function deleteRecord(uid){const r=records.find(x=>x.uid===uid);if(!r||!confirm(`确定删除 ${r.txnDate} ${r.category} ${money(r.amountCents)} 吗？`))return;await recordMutation(r,true);notifyCloud();await refresh();toast('记录已删除');}
function calcWeek(d){const start=monday(d);return{start,end:plusDays(start,6),prevStart:plusDays(start,-7),prevEnd:plusDays(start,-1)};}
const inRange=(r,from,to)=>r.txnDate>=from&&r.txnDate<=to;
function renderDashboard(){const today=new Date();const bounds=calcWeek(today);const current=records.filter(r=>inRange(r,iso(bounds.start),iso(bounds.end)));const prev=records.filter(r=>inRange(r,iso(bounds.prevStart),iso(bounds.prevEnd)));const currentNet=current.reduce((s,r)=>s+signCents(r),0),prevNet=prev.reduce((s,r)=>s+signCents(r),0);$('todayBadge').textContent=`${today.getMonth()+1}月${today.getDate()}日`;$('weekSpend').textContent=money(currentNet);$('weekPeriod').textContent=`${bounds.start.getMonth()+1}/${bounds.start.getDate()} – ${bounds.end.getMonth()+1}/${bounds.end.getDate()}`;$('weekComparison').textContent=prevNet>0?`较上周 ${currentNet>prevNet?'↑':'↓'}${Math.abs((currentNet-prevNet)/prevNet*100).toFixed(1)}%`:'本周实时统计';const monthPrefix=iso(today).slice(0,7);const monthly=shownRecords().filter(r=>r.txnDate.startsWith(monthPrefix));$('monthSpend').textContent=money(monthly.reduce((s,r)=>s+signCents(r),0));$('monthIncome').textContent=money(monthly.filter(r=>r.txnType==='income').reduce((s,r)=>s+r.amountCents,0));const days=Array.from({length:7},(_,i)=>{const day=iso(plusDays(bounds.start,i));return current.filter(r=>r.txnDate===day).reduce((s,r)=>s+signCents(r),0);});const max=Math.max(...days,100);$('weekBars').replaceChildren(...days.map((c,i)=>{const wrap=document.createElement('div');wrap.className='bar-group';const track=document.createElement('div');track.className='bar-track';const bar=document.createElement('div');bar.className='bar-col';bar.style.height=Math.max(3,Math.max(0,c)/max*115)+'px';bar.title=`周${'一二三四五六日'[i]}：${money(c)}`;track.append(bar);const label=document.createElement('div');label.className='bar-text';label.textContent='一二三四五六日'[i];wrap.append(track,label);return wrap;}));const byCat={};current.forEach(r=>{if(r.txnType==='expense'||r.txnType==='refund')byCat[r.category]=(byCat[r.category]||0)+signCents(r);});const cats=Object.entries(byCat).filter(x=>x[1]>0).sort((a,b)=>b[1]-a[1]);const catTotal=cats.reduce((s,x)=>s+x[1],0);$('categoryTotal').textContent=`${cats.length} 个类别`;$('categoryBreakdown').replaceChildren(...(cats.length?cats.slice(0,6).map(([name,value],i)=>{const el=document.createElement('div');el.className='category-row';const title=document.createElement('div');title.className='category-name';title.textContent=name;const track=document.createElement('div');track.className='category-bar';const bar=document.createElement('span');bar.style.width=(value/catTotal*100).toFixed(1)+'%';bar.style.background=['#2185e8','#20c6a5','#efad53','#9876e8','#81a3c2','#718de4'][i];track.append(bar);const amount=document.createElement('div');amount.className='category-money';amount.textContent=money(value);el.append(title,track,amount);return el;}):[(()=>{const x=document.createElement('div');x.className='empty-state';x.textContent='本周暂无消费记录';return x;})()]));$('insight').textContent=current.length===0?'开始记录一笔消费，就能查看本周统计。':cats.length?`本周消费较多的类别是「${cats[0][0]}」，约占已统计正向分类支出的 ${Math.round(cats[0][1]/catTotal*100)}%。这是基于实际账目的描述，不会推断消费动机。`:'本周还没有可统计的分类消费。';}
function renderHistory(){const now=new Date(),bounds=calcWeek(now),range=$('historyRange').value,type=$('historyType').value;let list=shownRecords().filter(r=>(range==='all'||range==='month'&&r.txnDate.startsWith(iso(now).slice(0,7))||range==='week'&&inRange(r,iso(bounds.start),iso(bounds.end)))&&(type==='all'||r.txnType===type));$('recordCount').textContent=`${list.length} 笔记录`;$('historyNet').textContent='净消费 '+money(list.reduce((s,r)=>s+signCents(r),0));const parent=$('historyList');parent.replaceChildren();if(!list.length){const d=document.createElement('div');d.className='empty-state';d.textContent='暂时没有符合条件的流水';parent.append(d);return;}const icons={expense:'↗',income:'↘',refund:'↶',transfer:'⇄'};list.slice(0,400).forEach(r=>{const row=document.createElement('div');row.className='txn';const icon=document.createElement('div');icon.className=`txn-icon ${r.txnType}`;icon.textContent=icons[r.txnType];const main=document.createElement('div');main.className='txn-main';const label=document.createElement('strong');label.textContent=r.note||r.category;const details=document.createElement('small');details.textContent=`${r.txnDate} · ${TYPES[r.txnType]} · ${r.category} · ${r.payment}${r.receivable?' · 原币 '+r.originalAmount:''}`;main.append(label,details);if(TAX.recordTax(r)>0){const tx=document.createElement('small');tx.className='txn-tax';tx.textContent='本笔冻结税款 '+money(TAX.recordTax(r));main.append(tx);}const right=document.createElement('div');const amount=document.createElement('div');amount.className='txn-amount '+r.txnType;amount.textContent=(r.txnType==='expense'?'−':r.txnType==='transfer'?'':'＋')+money(r.amountCents);const actions=document.createElement('div');actions.className='txn-actions';const edit=document.createElement('button');edit.textContent='编辑';edit.type='button';edit.addEventListener('click',()=>{if(r.receivable){showView('receivables');window.VascontaReceivables.goToClaim(r.claimId);}else editRecord(r.uid);});if(r.receivable)edit.textContent='查看应收';const del=document.createElement('button');del.textContent='删除';del.type='button';del.className='delete';del.addEventListener('click',()=>deleteRecord(r.uid).catch(e=>alert(e.message)));actions.append(edit);if(!r.receivable)actions.append(del);right.append(amount,actions);row.append(icon,main,right);parent.append(row);});if(list.length>400){const msg=document.createElement('div');msg.className='empty-state';msg.textContent='仅显示最近400笔，可导出全部明细';parent.append(msg);}}
function renderTaxHome(){
 const month=iso(new Date()).slice(0,7), v=TAX.rollingBudget(records,month);
 if(!v){
  $('homeRollingBudget').textContent='尚未启用';
  $('homeFrozenTax').textContent='—';
  $('homeBudgetRemain').textContent='—';
  $('homeBudgetRemain').classList.remove('vas-negative');
  $('homeTaxStart').textContent='2026年12月1日生效';
  $('homeTaxNote').textContent='11月正常记账，不征模拟税、不占用4000元预算，也不结转11月超支；12月从4000元起算。';
  return;
 }
 $('homeRollingBudget').textContent=money(v.budget);
 $('homeFrozenTax').textContent=money(v.freeze);
 $('homeBudgetRemain').textContent=money(v.remaining);
 $('homeBudgetRemain').classList.toggle('vas-negative',v.remaining<0);
 $('homeTaxStart').textContent=`${TAX.startMonth()}启用`;
 $('homeTaxNote').textContent=`真实净消费 ${money(v.spend)} · 本月预算占用 ${money(v.used)} · ${v.remaining<0?'已超预算，次月扣减':'节余额度次月结转'}`;
}
function renderAll(){renderDashboard();renderHistory();renderTaxHome();window.MyLedgerAnalytics?.render?.(shownRecords());window.VascontaPool?.render?.(records);}
function quoteCsv(s){const value=String(s??'');return /[",\r\n]/.test(value)?'"'+value.replace(/"/g,'""')+'"':value;}
function toCsv(items){const headings=['编号','日期','类型','金额(元)','类别','支付方式','备注','记录UID','模拟税率(%)','模拟税款(元)'];let lines=[headings.map(quoteCsv).join(',')];for(const r of items){lines.push([r.sourceId||'',r.txnDate,TYPES[r.txnType],(r.amountCents/100).toFixed(2),r.category,r.payment,r.note,r.uid,r.txnDate.slice(0,7)<TAX.startMonth()?0:(Number.isFinite(r.taxRatePct)?r.taxRatePct:''),r.txnDate.slice(0,7)<TAX.startMonth()?'0.00':(Number.isSafeInteger(r.taxCents)?(TAX.recordTax(r)/100).toFixed(2):'')].map(quoteCsv).join(','));}return '\uFEFF'+lines.join('\r\n')+'\r\n';}
function download(name,text,mime){const blob=new Blob([text],{type:mime});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
function filenameStamp(){return iso(new Date()).replaceAll('-','');}
function parseCsv(text){const result=[],row=[];let buf='',quoted=false;for(let i=0;i<text.length;i++){const ch=text[i];if(quoted){if(ch==='"'&&text[i+1]==='"'){buf+='"';i++;}else if(ch==='"')quoted=false;else buf+=ch;}else if(ch==='"')quoted=true;else if(ch===','){row.push(buf);buf='';}else if(ch==='\n'){row.push(buf.replace(/\r$/,''));if(row.some(v=>v!==''))result.push([...row]);row.length=0;buf='';}else buf+=ch;}if(quoted)throw Error('CSV 有未关闭的引号。');if(buf||row.length){row.push(buf);if(row.some(v=>v!==''))result.push([...row]);}if(!result.length)throw Error('CSV 文件为空。');result[0][0]=result[0][0].replace(/^\uFEFF/,'');const headers=result.shift();return result.map((values,i)=>{if(values.length>headers.length)throw Error(`CSV 第 ${i+2} 行字段数量错误。`);return Object.fromEntries(headers.map((name,index)=>[name,values[index]??'']));});}
function rowToRecord(row){for(const key of ['日期','类型','金额(元)','类别','支付方式','备注'])if(!(key in row))throw Error('CSV 缺少字段：'+key);const type=REVERSE_TYPES[(row['类型']||'').trim()]||(row['类型']||'').trim();if(!(type in TYPES))throw Error('未识别的收支类型：'+row['类型']);const date=parseDay((row['日期']||'').trim());const category=(row['类别']||'').trim(),payment=(row['支付方式']||'未记录').trim()||'未记录';if(!category||category.length>80||!payment||payment.length>40)throw Error('类别或支付方式无效。');const note=String(row['备注']||'').trim();if(note.length>2000)throw Error('备注超过 2000 字。');const sourceId=String(row['编号']||'').trim(),incomingUid=String(row['记录UID']||'').trim();const out={uid:incomingUid||((sourceId&&/^\d+$/.test(sourceId))?'pc:'+sourceId:uniqueId()),txnDate:date,txnType:type,amountCents:parseMoney(row['金额(元)']),category,payment,note,sourceId,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
  // Older CSV exports do not include tax columns: preserve their tax-free history.
  const taxRaw=String(row['模拟税款(元)']??'').trim();
  if(taxRaw!==''){
    if(!/^-?\d+(\.\d{1,2})?$/.test(taxRaw))throw Error('模拟税款格式无效。');
    out.taxCents=Math.round(Number(taxRaw)*100);
    if(!Number.isSafeInteger(out.taxCents)||Math.abs(out.taxCents)>1e12)throw Error('模拟税款超出范围。');
    const rateRaw=String(row['模拟税率(%)']??'').trim();
    out.taxRatePct=rateRaw!==''&&Number.isFinite(Number(rateRaw))?Number(rateRaw):0;
  }
  return out;}
function signature(r){return JSON.stringify([r.txnDate,r.txnType,r.amountCents,r.category,r.payment,r.note]);}
function previewRecords(incoming){const savedUid=new Set(records.map(r=>r.uid));const savedCount=new Map();records.forEach(r=>savedCount.set(signature(r),(savedCount.get(signature(r))||0)+1));const seen=new Map();let duplicates=0;const fresh=[];for(const r of incoming){const sig=signature(r);seen.set(sig,(seen.get(sig)||0)+1);if(savedUid.has(r.uid)||seen.get(sig)<= (savedCount.get(sig)||0))duplicates++;else fresh.push(r);}return {fresh,duplicates};}
async function fromFileText(file){const buffer=await file.arrayBuffer();let text=new TextDecoder('utf-8').decode(buffer);if(text.includes('\uFFFD')){try{const other=new TextDecoder('gb18030').decode(buffer);if(!other.includes('\uFFFD'))text=other;}catch{}}return text;}
async function importCsvFile(file){try{if(!file)return;if(file.size>15*1024*1024)throw Error('文件过大，请拆分后导入。');const rows=parseCsv(await fromFileText(file));if(rows.length>10000)throw Error('一次最多导入10000笔。');const incoming=rows.map((row,i)=>{try{return rowToRecord(row);}catch(e){throw Error(`第 ${i+2} 行：${e.message}`);}});const preview=previewRecords(incoming);pendingCsv=preview.fresh;const div=$('csvPreview');div.replaceChildren();const p=document.createElement('div');p.textContent=`文件共 ${incoming.length} 笔；可新增 ${preview.fresh.length} 笔；匹配重复 ${preview.duplicates} 笔。新增净消费：${money(preview.fresh.reduce((s,r)=>s+signCents(r),0))}。`;div.append(p);const tip=document.createElement('p');tip.textContent='导入会合并新记录，不会修改已有记录。若你在两端修改了相同账目，仍需人工检查重复。';div.append(tip);const btn=document.createElement('button');btn.className='primary-btn';btn.textContent='确认导入 '+preview.fresh.length+' 笔';btn.disabled=preview.fresh.length===0;btn.addEventListener('click',async()=>{try{for(const r of pendingCsv)await recordMutation(r);notifyCloud();pendingCsv=null;div.classList.add('hidden');$('csvInput').value='';await refresh();toast('历史账目导入成功');}catch(err){alert('导入失败：'+err.message);}});div.append(btn);div.classList.remove('hidden');}catch(err){alert('无法读取 CSV：'+err.message);$('csvInput').value='';}}
async function restoreJsonFile(file){try{if(!file||file.size>20*1024*1024)throw Error('备份文件无效或过大。');const value=JSON.parse(await fromFileText(file));if(value.app!=='MyLedgerMobile'||value.version!==1||!Array.isArray(value.records))throw Error('不是受支持的 MyLedger Mobile 备份。');if(value.records.length>10000)throw Error('备份超过记录数上限。');const incoming=value.records.map(r=>{const checked=rowToRecord({'日期':r.txnDate,'类型':TYPES[r.txnType],'金额(元)':(r.amountCents/100).toFixed(2),'类别':r.category,'支付方式':r.payment,'备注':r.note,'记录UID':r.uid,'编号':r.sourceId||''});return{...checked,createdAt:r.createdAt||checked.createdAt,updatedAt:r.updatedAt||checked.updatedAt,...(Number.isSafeInteger(r.taxCents)?{taxCents:r.taxCents,taxRatePct:r.taxRatePct||0}:{})};});const preview=previewRecords(incoming);if(!confirm(`备份含 ${incoming.length} 笔记录，将合并其中 ${preview.fresh.length} 笔新记录。已有记录不覆盖。继续吗？`))return;for(const r of preview.fresh)await recordMutation(r);notifyCloud();await refresh();toast(`已恢复 ${preview.fresh.length} 笔记录`);}catch(err){alert('恢复失败：'+err.message);}finally{$('jsonInput').value='';}}
function taxRecoveryCandidates(items){
  return items.filter(r=>r.txnType==='expense' && r.txnDate.slice(0,7)>=TAX.startMonth() &&
    !Number.isSafeInteger(r.taxCents) && TAX.calcTax(r.txnType,r.category,r.amountCents,r.txnDate)>0);
}
function showTaxRecovery(){
  const list=$('taxRecoveryList');list.replaceChildren();
  const candidates=taxRecoveryCandidates(records);
  const msg=document.createElement('p');msg.textContent=candidates.length?`发现 ${candidates.length} 笔缺失税额的应税候选记录。仅勾选确认原本应征税的记录；旧导入免税账目不要勾选。`:'没有发现缺失税额的应税候选记录（已有明确零税款的记录不会自动补税）。';list.append(msg);
  if(!candidates.length)return;
  const selected=new Map();
  const summary=document.createElement('p');const update=()=>{summary.textContent=`已选 ${selected.size} 笔 · 预计恢复 ${money([...selected.values()].reduce((s,r)=>s+TAX.calcTax(r.txnType,r.category,r.amountCents,r.txnDate),0))}`;};
  for(const r of candidates){
    const label=document.createElement('label');label.style.cssText='display:flex;align-items:center;gap:8px;padding:10px 0;border-bottom:1px solid #dfe6ee;overflow-wrap:anywhere;';
    const cb=document.createElement('input');cb.type='checkbox';cb.style.cssText='width:20px;height:20px;flex-shrink:0;';
    const detail=document.createElement('span');detail.textContent=`${r.txnDate} · ${r.category} · ${money(r.amountCents)} · 待恢复 ${money(TAX.calcTax(r.txnType,r.category,r.amountCents,r.txnDate))}${r.note?' · '+r.note:''}`;
    cb.addEventListener('change',()=>{if(cb.checked)selected.set(r.uid,r);else selected.delete(r.uid);update();});label.append(cb,detail);list.append(label);
  }
  list.append(summary);update();
  const btn=document.createElement('button');btn.type='button';btn.className='primary-btn';btn.textContent='确认恢复所选税款';list.append(btn);
  btn.addEventListener('click',async()=>{
    if(!selected.size){alert('请先勾选需要恢复的记录。');return;}
    if(!confirm('确认这些记录原本应征税，并已保存 JSON 备份？仅补齐缺失税额，不新增或重复消费。'))return;
    btn.disabled=true;
    try{
      let count=0;
      // Re-read and update within the same transaction so incoming cloud snapshots cannot race this repair.
      await new Promise((resolve,reject)=>{
        const tx=database.transaction(['transactions','syncOps'],'readwrite'),rows=tx.objectStore('transactions'),ops=tx.objectStore('syncOps'),owner=cloudOwner();
        for(const [uid,expected] of selected){
          const req=rows.get(uid);req.onsuccess=()=>{
            const r=req.result;
            if(!r||!taxRecoveryCandidates([r]).length||!['txnDate','txnType','amountCents','category'].every(k=>r[k]===expected[k])||(r.cloudOwner&&r.cloudOwner!==owner))return;
            const now=new Date().toISOString(),fixed={...r,taxCents:TAX.calcTax(r.txnType,r.category,r.amountCents,r.txnDate),taxRatePct:TAX.RATES[r.category],updatedAt:now};
            rows.put(fixed);if(owner)ops.put({uid,owner,kind:'upsert',changedAt:now,payload:fixed});count++;
          };
        }
        tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
      });
      await refresh();notifyCloud();showTaxRecovery();toast(`已恢复 ${count} 笔税款`);
    }catch(err){alert('恢复失败：'+err.message);}finally{btn.disabled=false;}
  });
}
async function init(){try{database=await openDatabase();$('txnDate').value=iso(new Date());updateDateDisplay();changeType('expense');$('txnDate').addEventListener('input',updateDateDisplay);$('txnDate').addEventListener('change',()=>{updateDateDisplay();updateTaxPreview();});$('txnDate').addEventListener('input',updateTaxPreview);$('amount').addEventListener('input',updateTaxPreview);$('category').addEventListener('change',updateTaxPreview);document.querySelectorAll('[data-view]').forEach(btn=>btn.addEventListener('click',()=>showView(btn.dataset.view)));document.querySelectorAll('.type-tab').forEach(btn=>btn.addEventListener('click',()=>changeType(btn.dataset.type)));$('entryForm').addEventListener('submit',saveRecord);$('cancelEdit').addEventListener('click',resetForm);$('historyRange').addEventListener('change',renderHistory);$('historyType').addEventListener('change',renderHistory);$('csvInput').addEventListener('change',e=>importCsvFile(e.target.files[0]));$('jsonInput').addEventListener('change',e=>restoreJsonFile(e.target.files[0]));$('exportCsv').addEventListener('click',()=>{download(`MyLedger_手机导出_${filenameStamp()}.csv`,toCsv(records),'text/csv;charset=utf-8');toast('已生成 CSV，请保存到“文件”App');});$('backupJson').addEventListener('click',()=>{download(`MyLedger_手机完整备份_${filenameStamp()}.json`,JSON.stringify({app:'MyLedgerMobile',version:1,exportedAt:new Date().toISOString(),records},null,2),'application/json;charset=utf-8');$('backupStatus').textContent='已生成备份文件，请确认已存入“文件”App。';toast('备份文件已生成');});$('scanTaxRecovery').addEventListener('click',showTaxRecovery);await refresh();if('storage' in navigator&&navigator.storage?.persist)navigator.storage.persist().catch(()=>{});if('serviceWorker' in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('./sw.js').catch(()=>{});window.dispatchEvent(new Event('myledger:ready'));updateTaxPreview();$('connection').textContent=navigator.onLine?'✓ 离线可用':'✓ 正在离线使用';window.addEventListener('online',()=>$('connection').textContent='✓ 离线可用');window.addEventListener('offline',()=>$('connection').textContent='✓ 正在离线使用');}catch(e){alert('初始化失败：'+e.message);}}
window.addEventListener('vasconta:receivables-changed',()=>{renderDashboard();renderHistory();window.MyLedgerAnalytics?.render?.(shownRecords());});
document.addEventListener('DOMContentLoaded',init);
