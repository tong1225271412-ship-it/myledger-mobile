/* VASCONTA V0.3.6.2 – deterministic housing fund and equal-principal mortgage subledger. */
(()=>{
'use strict';
const KEY='vasconta-housing-v1', LIM=1e12;
const $=id=>document.getElementById(id), clone=x=>JSON.parse(JSON.stringify(x));
const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
const monthKey=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'), today=()=>{const d=new Date();return monthKey(d)+'-'+String(d.getDate()).padStart(2,'0')};
const validMonth=m=>typeof m==='string'&&/^20\d\d-(0[1-9]|1[0-2])$/.test(m);
const validDay=d=>typeof d==='string'&&/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const shift=(m,n)=>monthKey(new Date(Number(m.slice(0,4)),Number(m.slice(5))-1+n,1,12));
const index=m=>Number(m.slice(0,4))*12+Number(m.slice(5))-1;
const money=x=>(x<0?'−':'')+'¥'+(Math.abs(x)/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const positive=x=>Number.isSafeInteger(x)&&x>=0&&x<=LIM;
function parse(raw){const s=String(raw).replace(/[¥￥,，\s]/g,'');if(!/^\d+(\.\d{1,2})?$/.test(s))throw Error('请输入非负金额，最多两位小数。');const [a,b='']=s.split('.'),c=Number(a)*100+Number((b+'00').slice(0,2));if(!positive(c))throw Error('金额超出范围。');return c;}
function annualBp(raw){const s=String(raw).trim();if(!/^\d+(\.\d{1,2})?$/.test(s))throw Error('利率须为百分数，最多两位小数。');const v=parse(s);if(v>2000)throw Error('请检查贷款年利率。');return v;}
const monthText=m=>Number(m.slice(0,4))+'年'+Number(m.slice(5))+'月';
function validate(x){
 if(!x||x.version!==1||typeof x.name!=='string'||!x.name.trim()||x.name.length>100||!['待交付','已交付'].includes(x.status)||!positive(x.cost)||x.cost<=0||!positive(x.loan)||x.loan<=0||x.loan>x.cost||!positive(x.remaining)||x.remaining>x.loan||!positive(x.fund)||!Number.isInteger(x.term)||x.term<12||x.term>480||!Number.isInteger(x.rateBp)||x.rateBp<0||x.rateBp>2000||!validMonth(x.start)||!validMonth(x.first)||index(x.start)<index(x.first)||index(x.start)-index(x.first)>x.term||!Array.isArray(x.rules)||!Array.isArray(x.adjustments)||!Array.isArray(x.overrides))throw Error('资产档案参数无效。');
 if(x.rules.length>600||x.adjustments.length>10000||x.overrides.length>600)throw Error('资产记录超出上限。');
 if(!x.rules.every(r=>r&&validMonth(r.month)&&r.month>=x.start&&positive(r.amount))||new Set(x.rules.map(r=>r.month)).size!==x.rules.length)throw Error('缴存规则无效或重复。');
 if(!x.adjustments.every(r=>r&&typeof r.id==='string'&&validDay(r.date)&&r.date.slice(0,7)>=x.start&&r.date<=today()&&['interest','add','subtract'].includes(r.type)&&positive(r.amount)&&r.amount>0&&typeof r.note==='string'&&r.note.length<=100)||new Set(x.adjustments.map(r=>r.id)).size!==x.adjustments.length)throw Error('公积金调整记录无效。');
 if(!x.overrides.every(r=>r&&validMonth(r.month)&&r.month>=x.start&&(['loan','deposit'].includes(r.kind))&&(r.month+'-'+(r.kind==='loan'?'16':'28'))<=today()&&(r.kind==='loan'?positive(r.principal)&&positive(r.interest)&&positive(r.fund)&&r.fund<=r.principal+r.interest:positive(r.amount)))||new Set(x.overrides.map(r=>r.month+'/'+r.kind)).size!==x.overrides.length)throw Error('实际更正记录无效或重复。');
 return clone(x);
}
let state=null,raw=null,error='',ready=false,historyMonth=null;
function load(){try{raw=localStorage.getItem(KEY);state=raw?validate(JSON.parse(raw)):null;error='';}catch(e){state=null;error=e.message;}}
function save(x,restore=false){const checked=validate(x);if(error&&!restore)throw Error('资产数据读取失败，请恢复备份。');if(localStorage.getItem(KEY)!==raw)throw Error('另一页面已经更新资产档案，请刷新。');const s=JSON.stringify(checked);localStorage.setItem(KEY,s);raw=s;state=checked;error='';}
function rule(x,m){return [...x.rules].filter(r=>r.month<=m).sort((a,b)=>b.month.localeCompare(a.month))[0]??null;}
function calculate(x,through){
 let fund=x.fund,remaining=x.remaining,paid=Math.min(x.term,index(x.start)-index(x.first)),events=[],blocked=null;
 if(through<x.start+'-01')return {fund,remaining,paid,events,blocked};
 const applyAdjust=r=>{if(r.type==='subtract'&&r.amount>fund){blocked={date:r.date,reason:'公积金扣减超过账面余额，请更正调整记录。'};return false;}const signed=r.type==='subtract'?-r.amount:r.amount;fund+=signed;events.push({id:'adjust/'+r.id,date:r.date,kind:'adjust',amount:signed,fundBalance:fund,remaining,note:r.note||({interest:'公积金结息',add:'公积金增加',subtract:'公积金减少'}[r.type])});return true;};
 for(let m=x.start,guard=0;m<=through.slice(0,7)&&guard<600;m=shift(m,1),guard++){
   const actions=x.adjustments.filter(a=>a.date.slice(0,7)===m&&a.date<=through).map(a=>({date:a.date,kind:'adjust',a}));
   if(m+'-16'<=through&&remaining>0&&paid<x.term)actions.push({date:m+'-16',kind:'loan'});
   if(m+'-28'<=through)actions.push({date:m+'-28',kind:'deposit'});
   actions.sort((a,b)=>a.date.localeCompare(b.date)||(a.kind==='adjust'?-1:b.kind==='adjust'?1:0));
   for(const action of actions){
     if(action.kind==='adjust'){if(!applyAdjust(action.a))break;continue;}
     const date=action.date,over=x.overrides.find(r=>r.kind===action.kind&&r.month===m);
     if(action.kind==='deposit'){
       const r=rule(x,m);if(!r&&!over){blocked={date,reason:monthText(m)+'公积金缴存额度尚未设置；后续扣款暂停推算，避免错误调减资金池。'};break;}
       const amount=over?.amount??r.amount;fund+=amount;events.push({id:'deposit/'+m,date,kind:'deposit',amount,fundBalance:fund,remaining,corrected:!!over});continue;
     }
     if(remaining<=0)continue;
     const principal=over?.principal??(paid+1>=x.term?remaining:Math.min(remaining,Math.round(x.loan/x.term)));
     const interest=over?.interest??Math.round(remaining*x.rateBp/120000);
     const total=principal+interest, fromFund=over?.fund??Math.min(fund,total);
     if(principal>remaining||fromFund>fund||fromFund>total){blocked={date,reason:monthText(m)+'实际还款更正超过剩余本金或可用公积金，请核对。'};break;}
     const cash=total-fromFund;remaining-=principal;fund-=fromFund;paid++;
     events.push({id:'loan/'+m,date,kind:'loan',principal,interest,total,fromFund,cash,remaining,fundBalance:fund,corrected:!!over});
   }
   if(blocked)break;
 }
 return {fund,remaining,paid,events,blocked};
}
function current(){return state?calculate(state,today()):null;}
function getRows(){
 if(error)throw Error('资产档案无法读取，请恢复资产备份。');
 const x=current();return x?x.events.filter(e=>e.kind==='loan'&&e.cash>0).map(e=>({id:'housing/'+e.id,date:e.date,currency:'CNY',amountCents:e.cash,type:'expense',source:'housing'})):[];
}
function status(){if(error)return {date:'0000-01-01',reason:error};return current()?.blocked??null;}
load();
const txt=(id,v)=>{$(id).textContent=v;};
function putMoney(id,v){txt(id,money(v));}
function setBar(id,value){$(id).style.width=Math.max(0,Math.min(100,value))+'%';}
function showError(msg){txt('wealthError',msg);$('wealthError').hidden=!msg;}
function makeSmall(parent,label,sub,buttonLabel,callback){const row=document.createElement('div');row.className='wealth-small-row';const left=document.createElement('div'),strong=document.createElement('strong'),small=document.createElement('small');strong.textContent=label;small.textContent=sub;left.append(strong,small);row.append(left);if(buttonLabel){const btn=document.createElement('button');btn.type='button';btn.className='soft-btn';btn.textContent=buttonLabel;btn.addEventListener('click',callback);row.append(btn);}parent.append(row);}
function notify(){window.dispatchEvent(new Event('vasconta:assets-changed'));paint();}
const DATE_IDS=['wFundDate'];
const MONTH_IDS=['wFirst','wStart','wDepositMonth','wCorrectMonth'];
function initMonthSelects(){
 const now=today().slice(0,7), recent=new Set();
 for(let delta=0;delta<=12;delta++){
  for(const offset of delta?[delta,-delta]:[0]){
   const m=shift(now,offset);if(validMonth(m))recent.add(m);
  }
 }
 function add(parent,m){const o=document.createElement('option');o.value=m;o.textContent=monthText(m);parent.append(o);}
 for(const id of MONTH_IDS){
  const el=$(id), previous=el.value, blank=document.createElement('option');
  blank.value='';blank.textContent='选择月份';el.replaceChildren(blank);
  const near=document.createElement('optgroup');near.label='近期月份';for(const m of recent)add(near,m);el.append(near);
  for(let y=2000;y<=2099;y++){
   const group=document.createElement('optgroup');group.label=y+'年';let count=0;
   for(let k=1;k<=12;k++){const m=y+'-'+String(k).padStart(2,'0');if(!recent.has(m)){add(group,m);count++;}}
   if(count)el.append(group);
  }
  el.value=validMonth(previous)?previous:'';
 }
}
function syncDateDisplays(){
 for(const id of DATE_IDS){
  const input=$(id),display=$(id+'Display');if(!input||!display)continue;
  const value=input.value,month=id!=='wFundDate';
  const valid=month?validMonth(value):validDay(value);
  display.textContent=valid?value.slice(0,4)+'年'+Number(value.slice(5,7))+'月'+(month?'':Number(value.slice(8,10))+'日'):(month?'选择月份':'选择日期');
  display.classList.toggle('is-placeholder',!valid);
 }
}
function setupFields(){if(!$('wStart').value)$('wStart').value=today().slice(0,7);}
function paintRules(){
 const el=$('wRules');el.replaceChildren();if(!state.rules.length){makeSmall(el,'尚未设置月缴存额度','本月28日前设置即可。',null);return;}
 for(const r of [...state.rules].sort((a,b)=>b.month.localeCompare(a.month))){makeSmall(el,monthText(r.month)+'起 · '+money(r.amount)+'/月','延续至下一条生效规则','删除',()=>{try{if(!confirm('删除规则会重新推算此后的缴存和还款，确认？'))return;save({...state,rules:state.rules.filter(x=>x.month!==r.month)});notify();}catch(e){alert(e.message);}});}
}
function paintAdjustments(){
 const el=$('wAdjustments');el.replaceChildren();for(const r of [...state.adjustments].sort((a,b)=>b.date.localeCompare(a.date))){makeSmall(el,(r.type==='subtract'?'−':'+')+money(r.amount)+' · '+({interest:'结息',add:'增加',subtract:'减少'}[r.type]),r.date+(r.note?' · '+r.note:''),'删除',()=>{try{if(!confirm('删除该调整？后续资金联动会重新计算。'))return;save({...state,adjustments:state.adjustments.filter(x=>x.id!==r.id)});notify();}catch(e){alert(e.message);}});}
}
function paintHistory(x){
 const select=$('wHistoryMonth'),now=today().slice(0,7),end=now<state.start?state.start:now;
 if(!historyMonth||historyMonth<state.start||historyMonth>end)historyMonth=end;
 select.replaceChildren();
 for(let m=end,i=0;m>=state.start&&i<600;m=shift(m,-1),i++){const o=document.createElement('option');o.value=m;o.textContent=monthText(m);select.append(o);}select.value=historyMonth;
 const el=$('wHistory');el.replaceChildren();const rows=x.events.filter(e=>e.date.slice(0,7)===historyMonth);
 txt('wHistoryCount',x.events.length+' 笔已生成');if(!rows.length){const p=document.createElement('p');p.textContent='本月暂未生成事项。';el.append(p);}
 for(const r of rows){const row=document.createElement('div');row.className='wealth-event';const day=document.createElement('span');day.className='wealth-event-date';day.textContent=r.date.slice(-2);const body=document.createElement('div'),label=document.createElement('strong'),small=document.createElement('small'),right=document.createElement('div'),amount=document.createElement('strong');
 label.textContent=r.kind==='loan'?'房贷还款'+(r.corrected?' · 已更正':' · 自动'):r.kind==='deposit'?'公积金缴存'+(r.corrected?' · 已更正':' · 自动'):r.note;
 small.textContent=r.kind==='loan'?'本金 '+money(r.principal)+' / 利息 '+money(r.interest)+' · 公积金 '+money(r.fromFund)+' · 资金池 '+money(r.cash):'公积金余额 '+money(r.fundBalance);
 amount.textContent=r.kind==='loan'?'−'+money(r.total):((r.amount>=0?'+':'')+money(r.amount));
 body.append(label,small);right.append(amount);if(r.kind!=='adjust'){const b=document.createElement('button');b.type='button';b.className='soft-btn';b.textContent='更正';b.addEventListener('click',()=>{ $('wCorrectPanel').open=true;$('wCorrectMonth').value=r.date.slice(0,7);$('wCorrectKind').value=r.kind;updateCorrection();$('wCorrectPanel').scrollIntoView({block:'nearest'});});right.append(b);}row.append(day,body,right);el.append(row);}
}
function paintForecast(x){
 const now=today(), horizon=shift(now.slice(0,7),12)+'-28', forecast=calculate(state,horizon), upcoming=forecast.events.filter(r=>r.kind==='loan'&&r.date>now).slice(0,12),n=upcoming[0]; 
 txt('wNextPay',n?money(n.total):x.remaining===0?'已还清':'—');txt('wNextDate',n?n.date:forecast.blocked?'待完善缴存规则':'暂无后续计划');txt('wNextFund',n?money(n.fromFund):'—');txt('wNextCash',n?money(n.cash):'—');
 const el=$('wForecast');el.replaceChildren();
 if(upcoming.length){for(const vals of [['还款日','应还金额','资金池补足'],...upcoming.map(r=>[r.date,money(r.total),money(r.cash)])]){const row=document.createElement('div');row.className='wealth-forecast-row'+(vals[0]==='还款日'?' wealth-forecast-head':'');for(const v of vals){const span=document.createElement('span');span.textContent=v;row.append(span);}el.append(row);}}
 if(forecast.blocked){const p=document.createElement('p');p.textContent='预测截至 '+forecast.blocked.date+'：'+forecast.blocked.reason;el.append(p);}else if(!upcoming.length){const p=document.createElement('p');p.textContent='暂无后续贷款。';el.append(p);}
}
function paint(){
 if(!ready)return;syncDateDisplays();showError(error);$('wealthSetup').hidden=!!state||!!error;$('wealthMain').hidden=!state;$('wExport').disabled=!state;
 if(!state){txt('wealthHomeValue',error?'需要核对资产档案':'尚未建立资产档案');txt('wealthHomeNote','房产 · 公积金 · 房贷');return;}
 const x=current(),p=window.VascontaPool?.getBalance?.()??null,receivable=window.VascontaReceivables?window.VascontaReceivables.getBalance():0,known=state.cost+x.fund-x.remaining+(receivable??0),full=receivable!==null&&!!p?.initialized&&!p.incomplete&&!x.blocked;
 txt('wNetLabel',full?'个人净资产 · CNY':'净资产估算（'+(!p?.initialized?'不含资金池':x.blocked||p.incomplete?'含未核对预计值':'不含资金池')+'）');putMoney('wNet',known+(p?.initialized?p.total:0));putMoney('wTotalAssets',state.cost+x.fund+(receivable??0)+(p?.initialized?p.total:0));putMoney('wTotalDebt',x.remaining);
 txt('wAsOf',(today()<state.start+'-01'?state.start+'-01 期初档案':today()+' · 按规则推算')+(full?'':' · 待核对'));
 txt('wCash',p?.initialized?money(p.total):'尚未初始化');txt('wReceivable',receivable===null?'待核对':money(receivable));putMoney('wProperty',state.cost);putMoney('wFundBalance',x.fund);putMoney('wDebt',x.remaining);
 putMoney('wPropertyCost',state.cost);putMoney('wEquity',state.cost-x.remaining);putMoney('wDown',state.cost-state.loan);putMoney('wOriginalDebt',state.loan);txt('wPropertyName',state.name);txt('wPropertyStatus',state.status);txt('wToggleDelivery',state.status==='待交付'?'标记为已交付':'标记为待交付');setBar('wEquityBar',(state.cost-x.remaining)*100/state.cost);
 txt('wLoanRate',(state.rateBp/100).toFixed(2)+'%');txt('wLoanCount','已还 '+x.paid+' / '+state.term+' 期');const percent=(state.loan-x.remaining)*100/state.loan;txt('wLoanPercent',percent.toFixed(2)+'% 本金');setBar('wLoanBar',percent);
 $('wPending').hidden=!x.blocked;if(x.blocked)txt('wPending',x.blocked.date+' · '+x.blocked.reason);
 txt('wealthHomeValue',money(known+(p?.initialized?p.total:0)));txt('wealthHomeNote',full?'房产 · 公积金 · 应收 · 资金池 − 房贷':!p?.initialized?'资产净额（不含资金池）':'预计值 · 待核对');
 paintRules();paintAdjustments();paintHistory(x);paintForecast(x);
}
function updateCorrection(){
 syncDateDisplays();const m=$('wCorrectMonth').value,k=$('wCorrectKind').value;$('wCorrectLoan').hidden=k!=='loan';$('wCorrectDeposit').hidden=k!=='deposit';
 if(!state||!validMonth(m))return;const x=calculate(state,m+'-'+(k==='loan'?'16':'28')),r=x.events.find(e=>e.id===k+'/'+m);
 if(k==='loan'){for(const [id,key] of [['wCorrectPrincipal','principal'],['wCorrectInterest','interest'],['wCorrectFund','fromFund']])$(id).value=r?String(r[key]/100):'';}
 else $('wCorrectAmount').value=r?String(r.amount/100):'';
}
function init(){
 if(ready)return;ready=true;initMonthSelects();for(const id of DATE_IDS){$(id).addEventListener('input',syncDateDisplays);$(id).addEventListener('change',syncDateDisplays);}setupFields();const now=today(),m=now.slice(0,7);$('wDepositMonth').value=state&&state.start>m?state.start:m;$('wFundDate').value=now;$('wCorrectMonth').value=m;
 $('wealthSetup').addEventListener('submit',e=>{e.preventDefault();try{if(state)throw Error('资产档案已存在。');const data={version:1,name:$('wHomeName').value.trim(),status:$('wStatus').value,cost:parse($('wCost').value),loan:parse($('wLoan').value),term:Number($('wYears').value)*12,rateBp:annualBp($('wRate').value),first:$('wFirst').value,start:$('wStart').value,remaining:parse($('wRemaining').value),fund:parse($('wFund').value),rules:[],adjustments:[],overrides:[]};save(data);$('wDepositMonth').value=state.start>m?state.start:m;notify();}catch(e){alert(e.message);}});
 $('wShowPool').onclick=()=>{const b=document.querySelector('.desktop-nav [data-view="pool"]')||document.querySelector('[data-view="pool"]');b?.click();};
 $('wToggleDelivery').onclick=()=>{try{if(!state)return;save({...state,status:state.status==='待交付'?'已交付':'待交付'});notify();}catch(e){alert(e.message);}};
 $('wDepositForm').addEventListener('submit',e=>{e.preventDefault();try{if(!state)return;const month=$('wDepositMonth').value,amount=parse($('wDepositAmount').value);if(!validMonth(month)||month<state.start)throw Error('请选择档案启用后的生效月份。');if(!confirm('确认 '+monthText(month)+' 起每月28日缴存 '+money(amount)+'？'))return;save({...state,rules:[...state.rules.filter(r=>r.month!==month),{month,amount}]});$('wDepositAmount').value='';notify();}catch(e){alert(e.message);}});
 $('wFundForm').addEventListener('submit',e=>{e.preventDefault();try{if(!state)return;const r={id:uid(),date:$('wFundDate').value,type:$('wFundType').value,amount:parse($('wFundAmount').value),note:$('wFundNote').value.trim()};const next={...state,adjustments:[...state.adjustments,r]};save(next);$('wFundAmount').value='';$('wFundNote').value='';notify();}catch(e){alert(e.message);}});
 $('wHistoryMonth').addEventListener('change',()=>{historyMonth=$('wHistoryMonth').value;paint();});
 for(const id of ['wCorrectMonth','wCorrectKind'])$(id).addEventListener('change',updateCorrection);
 $('wCorrectForm').addEventListener('submit',e=>{e.preventDefault();try{if(!state)return;const month=$('wCorrectMonth').value,kind=$('wCorrectKind').value;let r={month,kind};if(kind==='loan'){r={...r,principal:parse($('wCorrectPrincipal').value),interest:parse($('wCorrectInterest').value),fund:parse($('wCorrectFund').value)};}else r.amount=parse($('wCorrectAmount').value);const next=validate({...state,overrides:[...state.overrides.filter(o=>o.month!==month||o.kind!==kind),r]});const check=calculate(next,today());if(check.blocked&&check.blocked.date<=month+'-'+(kind==='loan'?'16':'28'))throw Error(check.blocked.reason);save(next);notify();updateCorrection();}catch(e){alert(e.message);}});
 $('wCorrectReset').onclick=()=>{try{if(!state)return;const month=$('wCorrectMonth').value,kind=$('wCorrectKind').value;if(!confirm('取消该实际更正并重新按自动规则推算？'))return;save({...state,overrides:state.overrides.filter(o=>o.month!==month||o.kind!==kind)});notify();updateCorrection();}catch(e){alert(e.message);}};
 $('wExport').onclick=()=>{if(!state)return;const blob=new Blob([JSON.stringify({app:'VascontaHousing',...state},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Vasconta_资产档案_'+today()+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);};
 $('wImport').addEventListener('change',async e=>{try{const f=e.target.files[0];if(!f)return;if(f.size>5*1024*1024)throw Error('文件过大。');const x=JSON.parse(await f.text());if(x.app!=='VascontaHousing')throw Error('请选择 Vasconta 资产档案 JSON。');const next=validate(x);if(!confirm(state?'导入会替换本机资产档案，原资金池和海外记录保留。请先备份，确认？':'确认导入资产初始档案？'))return;save(next,true);$('wDepositMonth').value=state.start>m?state.start:m;historyMonth=null;notify();}catch(e){alert('导入失败：'+e.message);}finally{e.target.value='';}});
 window.addEventListener('storage',e=>{if(e.key===KEY){load();historyMonth=null;notify();}});
 window.addEventListener('vasconta:pool-changed',paint);window.addEventListener('focus',()=>{if(state)notify();});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state)notify();});
 updateCorrection();paint();
}
window.VascontaHousing={getRows,status,calculate,onViewChange(view){if(view==='wealth'){init();notify();}}};
document.addEventListener('DOMContentLoaded',init);
})();
