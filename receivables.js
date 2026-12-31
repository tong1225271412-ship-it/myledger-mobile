/* Receivables: canonical local claims and receipts, one atomic save; cash rows are derived. */
(()=>{
'use strict';
const KEY='vasconta-receivables-v1', LIMIT=1e12, CAT={salary:'预发工资',bonus:'绩效奖金',travel:'出差补助'}, FX={CNY:10,USD:70,MZN:1}, HIST='历史应收账款冲销';
const $=id=>document.getElementById(id), txt=(id,v)=>{$(id).textContent=v;};
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
const day=d=>typeof d==='string'&&/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const cents=x=>Number.isSafeInteger(x)&&x>0&&x<=LIMIT;
const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
const eq=(n,c)=>Math.round(n*FX[c]/10);
const money=(n,c='CNY')=>({CNY:'¥',USD:'$',MZN:'MT '}[c])+(n/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
function parse(s){s=String(s).trim().replace(/[,，]/g,'');if(!/^\d+(\.\d{1,2})?$/.test(s))throw Error('金额必须为正数，最多两位小数。');const [a,b='']=s.split('.'),n=Number(a)*100+Number((b+'00').slice(0,2));if(!cents(n))throw Error('请输入有效金额。');return n;}
const sum=(a,fn)=>a.reduce((s,x)=>s+fn(x),0);
const paid=r=>sum(r.receipts,x=>x.cny),due=r=>r.amount-paid(r);
let raw=null,state={version:1,claims:[],historical:[]},error='',ready=false,editing=null,historicalEditing=null,historicalOpen=false,targets=[],selected=new Set();
function validate(x){
 if(!x||x.version!==1||!Array.isArray(x.claims)||x.claims.length>20000)throw Error('应收档案格式无效。');
 const ids=new Set();const id=v=>{if(typeof v!=='string'||!v||v.length>200||ids.has(v))throw Error('重复或无效记录编号。');ids.add(v);};
 for(const r of x.claims){
  if(!r||!Object.hasOwn(CAT,r.category)||typeof r.period!=='string'||!r.period.trim()||r.period.length>100||!day(r.date)||r.date>today()||!cents(r.amount)||typeof r.note!=='string'||r.note.length>200||!Array.isArray(r.receipts))throw Error('应收记录格式无效。');id(r.id);
  for(const a of r.receipts){if(!a||!day(a.date)||a.date<r.date||a.date>today()||!Object.hasOwn(FX,a.currency)||!cents(a.amount)||!cents(a.cny)||a.cny!==eq(a.amount,a.currency)||(a.currency==='MZN'&&a.amount%10!==0))throw Error('到账记录格式无效。');id(a.id);}
  if(paid(r)>r.amount)throw Error('累计核销不得超过应收金额。');
 }
 if(!Number.isSafeInteger(sum(x.claims,r=>r.amount)))throw Error('累计金额超出范围。');
 const historical=x.historical===undefined?[]:x.historical;
 if(!Array.isArray(historical)||historical.length>20000)throw Error('历史到账档案格式无效。');
 for(const a of historical){
  if(!a||!day(a.date)||a.date>today()||!Object.hasOwn(FX,a.currency)||!cents(a.amount)||!Number.isSafeInteger(a.cny)||a.cny<0||a.cny!==eq(a.amount,a.currency)||typeof a.note!=='string'||a.note.length>200)throw Error('历史到账记录格式无效。');
  id(a.id);
 }
 if(!Number.isSafeInteger(sum(historical,a=>a.cny)))throw Error('历史到账累计金额超出范围。');
 return {version:1,claims:x.claims,historical};
}
function load(){try{raw=localStorage.getItem(KEY);state=raw===null?{version:1,claims:[],historical:[]}:validate(JSON.parse(raw));error='';}catch(e){error='应收档案读取失败：'+e.message;state={version:1,claims:[],historical:[]};}}
function save(next,restore=false){if(error&&!restore)throw Error(error);if(localStorage.getItem(KEY)!==raw)throw Error('数据已在另一页面更新，请刷新后重试。');const checked=validate(next),s=JSON.stringify(checked);localStorage.setItem(KEY,s);raw=s;state=checked;error='';}
function getRows(){if(error)throw Error(error);return [...state.claims.flatMap(r=>r.receipts.map(a=>({id:'receivable/'+a.id,date:a.date,type:'income',currency:a.currency,amountCents:a.amount,source:'receivable',claimId:r.id,cny:a.cny,category:CAT[r.category],note:r.period}))),...state.historical.map(a=>({id:'historical-receivable/'+a.id,date:a.date,type:'income',currency:a.currency,amountCents:a.amount,source:'receivable',claimId:a.id,cny:a.cny,category:HIST,note:a.note||HIST,historical:true}))];}
function historyRows(){if(error)return [];return getRows().map(a=>({uid:a.id,txnDate:a.date,txnType:'income',amountCents:a.cny,category:a.category,payment:(a.historical?'历史款到账':'应收核销')+' · '+a.currency,note:a.note,createdAt:a.date,receivable:true,claimId:a.claimId,originalAmount:money(a.amountCents,a.currency)}));}
function getBalance(){return error?null:sum(state.claims,due);}
function n(tag,cls,label){const el=document.createElement(tag);if(cls)el.className=cls;if(label!==undefined)el.textContent=label;return el;}
function btn(text,fn,cls='soft-btn'){const b=n('button',cls,text);b.type='button';b.addEventListener('click',()=>run(fn));return b;}
function run(fn){try{fn();}catch(e){alert(e.message);}}
function redraw(){paint();window.dispatchEvent(new Event('vasconta:receivables-changed'));}
function dateDisplays(){for(const id of ['rcDate','rcReceiptDate','rcHistoricalDate']){const d=$(id).value;txt(id+'Display',day(d)?d.slice(0,4)+'年'+Number(d.slice(5,7))+'月'+Number(d.slice(8))+'日':'选择日期');}}
function closeForms(){editing=null;historicalEditing=null;historicalOpen=false;targets=[];$('rcForm').hidden=true;$('rcReceiptForm').hidden=true;$('rcHistoricalForm').hidden=true;}
function scrollTo(el){el.scrollIntoView?.({block:'start',behavior:'auto'});}
function form(r){if(error)throw Error(error);closeForms();editing=r?.id??null;txt('rcFormTitle',r?'修改应收账款':'确认应收账款');$('rcCategory').value=r?.category||'salary';$('rcPeriod').value=r?.period||'';$('rcDate').value=r?.date||today();$('rcAmount').value=r?(r.amount/100).toFixed(2):'';$('rcNote').value=r?.note||'';categoryHint();dateDisplays();$('rcForm').hidden=false;scrollTo($('rcForm'));}
function categoryHint(){const c=$('rcCategory').value;txt('rcPeriodLabel',{salary:'所属月份',bonus:'所属年度或期间',travel:'出差项目'}[c]||'所属期间');const p=$('rcPeriod');p.placeholder={salary:'例如：2027年1月',bonus:'例如：2026年度绩效',travel:'例如：莫桑比克出差'}[c]||'';}
function beginReceipt(ids){if(error)throw Error(error);const rows=state.claims.filter(r=>ids.includes(r.id)&&due(r)>0);if(!rows.length||rows.length!==ids.length)throw Error('没有可核销的应收记录。');closeForms();targets=ids;const amount=sum(rows,due);txt('rcReceiptCount',rows.length+' 笔');txt('rcReceiptTarget',rows.map(r=>CAT[r.category]+' · '+r.period).join('；'));txt('rcDue',money(amount));$('rcReceiptDate').value=today();$('rcCurrency').value='CNY';$('rcCurrency').disabled=ids.length>1;$('rcReceiptAmount').value=(amount/100).toFixed(2);$('rcReceiptAmount').readOnly=ids.length>1;dateDisplays();receiptPreview();$('rcReceiptForm').hidden=false;scrollTo($('rcReceiptForm'));}
function receiptPreview(){try{txt('rcReceiptPreview',money(eq(parse($('rcReceiptAmount').value),$('rcCurrency').value)));}catch{txt('rcReceiptPreview','—');}}
function historicalForm(a){if(error)throw Error(error);closeForms();historicalEditing=a?.id??null;historicalOpen=true;txt('rcHistoricalTitle',a?'修改历史应收账款冲销':HIST);$('rcHistoricalDate').value=a?.date||today();$('rcHistoricalCurrency').value=a?.currency||'CNY';$('rcHistoricalAmount').value=a?(a.amount/100).toFixed(2):'';$('rcHistoricalNote').value=a?.note||'';dateDisplays();historicalPreview();$('rcHistoricalForm').hidden=false;scrollTo($('rcHistoricalForm'));}
function historicalPreview(){try{txt('rcHistoricalPreview',money(eq(parse($('rcHistoricalAmount').value),$('rcHistoricalCurrency').value)));}catch{txt('rcHistoricalPreview','—');}}
function cashNote(date){const p=window.VascontaPool?.getBalance?.();return !p?.initialized?'资金池尚未初始化；早于期初的到账需已包含在盘点余额中。':date.slice(0,7)<p.startMonth?'到账早于资金池期初，不重复加进期初余额。':p.closedThrough&&date.slice(0,7)<=p.closedThrough?'所属月份已经盘点，需重新核对该月结算。':'到账将同步增加资金池。';}
function paintHistorical(){
 const list=$('rcHistoricalList');list.replaceChildren();$('rcHistoricalNew').disabled=!!error;txt('rcHistoricalTotal',error?'—':money(sum(state.historical,a=>a.cny)));txt('rcHistoricalCount',state.historical.length+' 笔');
 if(!state.historical.length)list.append(n('div','empty-state',error?'请恢复有效备份。':'暂无历史到账记录'));
 for(const a of [...state.historical].sort((a,b)=>b.date.localeCompare(a.date))){
  const item=n('article','rc-item'),head=n('div','rc-item-head'),left=n('div');left.append(n('strong','',a.note||HIST),n('small','','到账日期 '+a.date+' · '+a.currency));head.append(left,n('span','rc-badge paid','已到账'));item.append(head);
  const amounts=n('div','rc-amounts');for(const [l,v] of [['实际到账',money(a.amount,a.currency)],['折合人民币',money(a.cny)]]){const box=n('div');box.append(n('small','',l),n('strong','',v));amounts.append(box);}item.append(amounts);
  const actions=n('div','rc-item-actions');actions.append(btn('编辑',()=>historicalForm(a)),btn('撤销到账',()=>{if(confirm('撤销这笔历史到账？收入流水及资金池将同步更正，不改变应收余额；已月结月份需重新核对。')){save({...state,historical:state.historical.filter(x=>x.id!==a.id)});closeForms();redraw();}}));item.append(actions);list.append(item);
 }
}
function paint(){
 if(!ready)return;paintHistorical();const balance=getBalance();txt('rcError',error);$('rcError').hidden=!error;txt('rcHome',error?'待核对':money(balance));txt('rcTotal',error?'—':money(balance));txt('rcConfirmed',error?'—':money(sum(state.claims,r=>r.amount)));txt('rcReceived',error?'—':money(sum(state.claims,paid)));txt('rcCount',state.claims.filter(r=>due(r)>0).length+' 笔待收款');$('rcNew').disabled=!!error;$('rcExport').disabled=!!error;
 const cat=$('rcCategories');cat.replaceChildren();for(const [k,label] of Object.entries(CAT)){const row=n('div','rc-category');row.append(n('span','rc-dot'),n('span','',label),n('strong','',error?'—':money(sum(state.claims.filter(r=>r.category===k),due))));cat.append(row);}
 const filter=$('rcFilter').value||'all',status=$('rcStatus').value||'open',rows=state.claims.filter(r=>(filter==='all'||r.category===filter)&&(status==='all'||(status==='paid'?due(r)===0:due(r)>0))).sort((a,b)=>b.date.localeCompare(a.date)||b.period.localeCompare(a.period));
 selected=new Set([...selected].filter(id=>rows.some(r=>r.id===id&&due(r)>0)));txt('rcListCount',rows.length+' 笔');txt('rcSelected','已选 '+selected.size+' 笔');$('rcBatch').disabled=!selected.size||!!error;
 const list=$('rcList');list.replaceChildren();if(!rows.length)list.append(n('div','empty-state',error?'请恢复有效备份。':'暂无符合条件的应收记录'));
 for(const r of rows){
  const item=n('article','rc-item'),head=n('div','rc-item-head'),left=n('div');left.append(n('strong','',CAT[r.category]+' · '+r.period),n('small','','确认日期 '+r.date));head.append(left,n('span','rc-badge'+(due(r)===0?' paid':''),due(r)===0?'已发放':paid(r)?'部分发放':'待发放'));item.append(head);
  if(r.note)item.append(n('p','rc-meta',r.note));const amounts=n('div','rc-amounts');for(const [l,v] of [['应收金额',r.amount],['尚未到账',due(r)]]){const a=n('div');a.append(n('small','',l),n('strong','',money(v)));amounts.append(a);}item.append(amounts);
  const actions=n('div','rc-item-actions');if(due(r)>0)actions.append(btn('已发放 / 收款',()=>beginReceipt([r.id]),'primary-btn'));actions.append(btn('编辑',()=>form(r)));
  if(!r.receipts.length)actions.append(btn('删除',()=>{if(confirm('删除这笔未核销的应收账款？')){save({...state,claims:state.claims.filter(x=>x.id!==r.id)});closeForms();redraw();}}));
  if(due(r)>0){const label=n('label'),cb=n('input');cb.type='checkbox';cb.checked=selected.has(r.id);cb.addEventListener('change',()=>{if(cb.checked)selected.add(r.id);else selected.delete(r.id);txt('rcSelected','已选 '+selected.size+' 笔');$('rcBatch').disabled=!selected.size;});label.append(cb,n('span','','批量'));actions.append(label);}item.append(actions);
  for(const a of r.receipts){const line=n('div','rc-payment');line.append(n('span','',a.date+' · 到账 '+money(a.amount,a.currency)+(a.currency==='CNY'?'':'（核销 '+money(a.cny)+'）')),btn('撤销',()=>{if(confirm('撤销此笔到账？应收款、收入流水及资金池会同步恢复；已月结的月份需重新核对。')){save({...state,claims:state.claims.map(x=>x.id===r.id?{...x,receipts:x.receipts.filter(y=>y.id!==a.id)}:x)});closeForms();redraw();}}));item.append(line);}list.append(item);
 }
}
function init(){if(ready)return;ready=true;$('rcFilter').value='all';$('rcStatus').value='open';$('rcNew').addEventListener('click',()=>run(()=>form()));$('rcCancel').addEventListener('click',closeForms);$('rcReceiptCancel').addEventListener('click',closeForms);$('rcCategory').addEventListener('change',categoryHint);
 for(const id of ['rcDate','rcReceiptDate','rcHistoricalDate']){$(id).max=today();$(id).addEventListener('change',dateDisplays);$(id).addEventListener('input',dateDisplays);}
 $('rcHistoricalNew').addEventListener('click',()=>run(()=>historicalForm()));$('rcHistoricalCancel').addEventListener('click',closeForms);
 $('rcHistoricalCurrency').addEventListener('change',historicalPreview);$('rcHistoricalAmount').addEventListener('input',historicalPreview);
 $('rcHistoricalForm').addEventListener('submit',e=>{e.preventDefault();run(()=>{
  if(!historicalOpen)throw Error('请先打开历史应收账款冲销表单。');
  const old=state.historical.find(a=>a.id===historicalEditing);if(historicalEditing&&!old)throw Error('原到账记录不存在。');
  const date=$('rcHistoricalDate').value,currency=$('rcHistoricalCurrency').value,amount=parse($('rcHistoricalAmount').value),note=$('rcHistoricalNote').value.trim();
  if(!day(date)||date>today()||!Object.hasOwn(FX,currency))throw Error('请填写有效的实际到账日期和币种。');
  const a={id:old?.id||uid(),date,currency,amount,cny:eq(amount,currency),note};
  const duplicate=getRows().some(r=>r.claimId!==old?.id&&r.date===date&&r.currency===currency&&r.amountCents===amount);
  if(duplicate&&!confirm('已有相同日期、币种及金额的到账记录，请检查是否重复。仍要继续？'))return;
  if(!confirm((old?'修改':'确认')+'历史到账 '+money(amount,currency)+'？\n'+cashNote(date)+'\n请确认该款未在其他模块重复登记，且不属于已经录入的应收账款。'))return;
  save({...state,historical:[...state.historical.filter(x=>x.id!==a.id),a]});closeForms();redraw();scrollTo($('rcHistoricalList'));
 });});
 $('rcForm').addEventListener('submit',e=>{e.preventDefault();run(()=>{const old=state.claims.find(r=>r.id===editing);if(editing&&!old)throw Error('原记录不存在。');const r={id:old?.id||uid(),category:$('rcCategory').value,period:$('rcPeriod').value.trim(),date:$('rcDate').value,amount:parse($('rcAmount').value),note:$('rcNote').value.trim(),receipts:old?.receipts||[]};if(!day(r.date)||r.date>today()||!r.period)throw Error('请填写有效日期和所属期间。');if(state.claims.some(x=>x.id!==r.id&&x.category===r.category&&x.period===r.period)&&!confirm('同类别及所属期间已有记录，仍要保存吗？'))return;save({...state,claims:[...state.claims.filter(x=>x.id!==r.id),r]});closeForms();redraw();});});
 $('rcCurrency').addEventListener('change',()=>{receiptPreview();});$('rcReceiptAmount').addEventListener('input',receiptPreview);$('rcBatch').addEventListener('click',()=>run(()=>beginReceipt([...selected])));
 $('rcReceiptForm').addEventListener('submit',e=>{e.preventDefault();run(()=>{if(!targets.length)throw Error('请先选择应收账款。');const rows=state.claims.filter(r=>targets.includes(r.id)),date=$('rcReceiptDate').value,currency=$('rcCurrency').value,amount=parse($('rcReceiptAmount').value),cny=eq(amount,currency),total=sum(rows,due);if(rows.length!==targets.length||rows.some(r=>due(r)<=0||date<r.date)||!day(date)||date>today()||!cents(cny)||cny>total)throw Error('日期不得早于确认日或晚于今天，到账金额不得超过未收余额。');if(currency==='MZN'&&amount%10!==0)throw Error('莫币到账金额须为0.10 MT的整数倍，以准确核销人民币分。');if(rows.length>1&&(currency!=='CNY'||amount!==total))throw Error('批量到账仅支持人民币全额核销。');
 const p=window.VascontaPool?.getBalance?.();const note=!p?.initialized?'资金池尚未初始化；以后建立期初时，早于期初的到账需已包含在盘点余额中。':date.slice(0,7)<p.startMonth?'到账早于资金池期初，不重复加进期初余额。':p.closedThrough&&date.slice(0,7)<=p.closedThrough?'所属月份已经盘点，需重新核对该月结算。':'到账将同步增加资金池。';
 if(!confirm('确认实际到账 '+money(amount,currency)+'，核销 '+money(cny)+'？\n'+note+'\n请确认该款项未在其他模块重复记账。'))return;
 save({...state,claims:state.claims.map(r=>targets.includes(r.id)?{...r,receipts:[...r.receipts,{id:uid(),date,currency,amount:rows.length>1?due(r):amount,cny:rows.length>1?due(r):cny}]}:r)});selected.clear();closeForms();$('rcStatus').value='all';redraw();scrollTo($('rcList'));});});
 for(const id of ['rcFilter','rcStatus'])$(id).addEventListener('change',paint);
 $('rcExport').addEventListener('click',()=>run(()=>{if(error)throw Error(error);const url=URL.createObjectURL(new Blob([JSON.stringify({app:'VascontaReceivables',...state},null,2)],{type:'application/json'})),a=n('a');a.href=url;a.download='Vasconta_应收账款_'+today()+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}));
 $('rcImport').addEventListener('change',async e=>{try{const f=e.target.files[0];if(!f)return;if(f.size>10*1024*1024)throw Error('文件过大。');const x=JSON.parse(await f.text());if(x.app!=='VascontaReceivables')throw Error('请选择应收账款 JSON。');const next=validate(x);if(confirm('恢复将替换应收、核销及历史应收账款冲销记录，并重新计算资金池流水及资产。请先备份当前数据。')){save(next,true);selected.clear();closeForms();redraw();}}catch(e){alert(e.message);}finally{e.target.value='';}});
 window.addEventListener('storage',e=>{if(e.key===KEY){load();selected.clear();closeForms();redraw();}});paint();
}
load();
window.VascontaReceivables={getRows,getBalance,historyRows,onViewChange(v){if(v==='receivables'){init();paint();}},goToClaim(id){init();$('rcFilter').value='all';$('rcStatus').value='all';paint();const r=state.claims.find(x=>x.id===id);if(r)form(r);else{const a=state.historical.find(x=>x.id===id);if(a)historicalForm(a);}}};
window.addEventListener('DOMContentLoaded',init);
})();
