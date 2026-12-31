/* VASCONTA V0.3.6.4 – original-currency balances, fixed internal valuation. */
(()=>{
'use strict';
const KEY='vasconta-fund-pool-v2', OLD='vasconta-fund-pool-v1', CS=['CNY','USD','MZN'], LIM=1e12;
const $=id=>document.getElementById(id), zero=()=>({CNY:0,USD:0,MZN:0}), clone=x=>JSON.parse(JSON.stringify(x));
const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
const monthKey=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'), todayMonth=()=>monthKey(new Date()), today=()=>monthKey(new Date())+'-'+String(new Date().getDate()).padStart(2,'0');
const validMonth=m=>typeof m==='string'&&/^20\d\d-(0[1-9]|1[0-2])$/.test(m);
const validDay=d=>typeof d==='string'&&/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const shift=(m,n)=>monthKey(new Date(Number(m.slice(0,4)),Number(m.slice(5))-1+n,1,12));
const monthText=m=>Number(m.slice(0,4))+'年'+Number(m.slice(5))+'月';
const validC=x=>Number.isSafeInteger(x)&&x>=0&&x<=LIM;
const vec=(x,neg=false)=>x&&CS.every(c=>Number.isSafeInteger(x[c])&&Math.abs(x[c])<=LIM&&(neg||x[c]>=0));
const plus=(a,b)=>Object.fromEntries(CS.map(c=>[c,a[c]+b[c]]));
const sub=(a,b)=>Object.fromEntries(CS.map(c=>[c,a[c]-b[c]]));
const total=a=>Math.round((a.CNY*10+a.USD*70+a.MZN)/10);
const money=(x,c='CNY')=>(x<0?'−':'')+({CNY:'¥',USD:'$',MZN:'MT '}[c])+ (Math.abs(x)/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const signed=(x,c='CNY')=>(x>0?'+':'')+money(x,c);
function parse(raw){const s=String(raw).replace(/[¥￥,，\s]/g,'');if(!/^\d+(\.\d{1,2})?$/.test(s))throw Error('金额须为非负数字，最多两位小数。');const [a,b='']=s.split('.'),c=Number(a)*100+Number((b+'00').slice(0,2));if(!validC(c))throw Error('金额超出范围。');return c;}
const readVec=prefix=>Object.fromEntries(CS.map(c=>[c,parse($(prefix+c).value)]));
function validOp(x,start){
 return !!x&&typeof x.id==='string'&&validDay(x.date)&&x.date.slice(0,7)>=start&&x.date<=today()&&validC(x.amount)&&x.amount>0&&(
 (x.kind==='fx'&&['buy','sell'].includes(x.direction)&&x.amount%10===0)||
 (x.kind==='other'&&['USD','MZN'].includes(x.currency)&&['income','expense'].includes(x.type)&&typeof x.note==='string'&&x.note.length<=100));
}
function validate(x){
 if(!x||x.version!==2||!validMonth(x.startMonth)||!vec(x.opening)||!Array.isArray(x.closes)||x.closes.length>900||!Array.isArray(x.ops)||x.ops.length>50000||!x.ops.every(o=>validOp(o,x.startMonth))||new Set(x.ops.map(o=>o.id)).size!==x.ops.length)throw Error('资金池 V2 数据格式无效。');
 let m=x.startMonth;
 for(const c of x.closes){if(!c||c.month!==m||m>=todayMonth()||!vec(c.actual)||!vec(c.opening)||!vec(c.income)||!vec(c.expense)||!vec(c.refund)||!vec(c.fx,true)||!vec(c.overseas)||typeof c.confirmedAt!=='string')throw Error('月结记录不连续或格式无效。');m=shift(m,1);}
 return clone(x);
}
let state=null,raw=null,legacy=null,error='',records=[],selected=null,ready=false,ledgerReady=false,lastMonth=null,lastSignature='',fundingError='',assetPending=null,fxEdit=null,otherEdit=null,openingEditRaw=null;
function load(){
 try{raw=localStorage.getItem(KEY);state=raw?validate(JSON.parse(raw)):null;error='';legacy=null;
 if(!state&&raw===null){const old=localStorage.getItem(OLD);if(old){const x=JSON.parse(old);if(x.version!==1||!validMonth(x.startMonth)||!validC(x.openingCents)||!Array.isArray(x.closes)||x.closes.some((c,i)=>c.month!==shift(x.startMonth,i)||!validC(c.actualCents)))throw Error('旧版资金池格式异常，请先保留旧备份。');legacy={month:shift(x.startMonth,x.closes.length),balance:x.closes.at(-1)?.actualCents??x.openingCents,count:x.closes.length};}}}
 catch(e){state=null;error=e.message;}
}
function save(next,restore=false){const checked=validate(next);if(error&&!restore)throw Error('现有数据读取失败，请先恢复备份。');if(localStorage.getItem(KEY)!==raw)throw Error('另一页面已更新数据，请刷新后再操作。');const s=JSON.stringify(checked);localStorage.setItem(KEY,s);raw=s;state=checked;error='';legacy=null;}
const openMonth=()=>shift(state.startMonth,state.closes.length);
function projectRows(){
 fundingError='';assetPending=null;let rows=[];
 try{if(!window.VascontaOverseasFunding)throw Error('海外模块未加载');rows=window.VascontaOverseasFunding.getRows();}
 catch(e){fundingError=e.message;}
 try{if(!window.VascontaHousing)throw Error('资产模块未加载');rows=[...rows,...window.VascontaHousing.getRows()];assetPending=window.VascontaHousing.status();}
 catch(e){fundingError=[fundingError,e.message].filter(Boolean).join('；');}
 try{if(window.VascontaReceivables)rows=[...rows,...window.VascontaReceivables.getRows()];}
 catch(e){fundingError=[fundingError,e.message].filter(Boolean).join('；');}
 return rows;
}
function flow(m,overseas){
 const f={income:zero(),expense:zero(),refund:zero(),fx:zero(),overseas:zero(),housing:zero()};
 const within=d=>typeof d==='string'&&d.slice(0,7)===m&&d<=today();
 for(const r of records){if(within(r.txnDate)&&validC(r.amountCents)&&['income','expense','refund'].includes(r.txnType))f[r.txnType].CNY+=r.amountCents;}
 for(const r of overseas){if(within(r.date)&&CS.includes(r.currency)&&validC(r.amountCents)&&['expense','income'].includes(r.type)){f[r.type][r.currency]+=r.amountCents;if(r.type==='expense'){if(r.source==='housing')f.housing[r.currency]+=r.amountCents;else f.overseas[r.currency]+=r.amountCents;}}}
 for(const o of state.ops){if(!within(o.date))continue;if(o.kind==='fx'){const sign=o.direction==='buy'?1:-1;f.fx.MZN+=sign*o.amount;f.fx.CNY-=sign*o.amount/10;}else{f[o.type][o.currency]+=o.amount;}}
 return f;
}
function liveBalance(rows){
 const open=openMonth(),now=todayMonth(),home=details(open,rows);let live=home.expected;
 for(let m=shift(open,1);m<=now;m=shift(m,1)){const f=flow(m,rows);live=plus(sub(plus(live,f.income),f.expense),plus(f.refund,f.fx));}
 return {initialized:true,startMonth:state.startMonth,closedThrough:state.closes.at(-1)?.month,total:total(live),balances:live,incomplete:!!fundingError||!!assetPending||!ledgerReady||state.closes.some(c=>details(c.month,rows).stale)};
}
function notifyAssets(){window.dispatchEvent(new Event('vasconta:pool-changed'));}
function details(m,rows){
 const i=state.closes.findIndex(c=>c.month===m),pos=i<0?state.closes.length:i,saved=i<0?null:state.closes[i], opening=pos?state.closes[pos-1].actual:state.opening;
 const f=flow(m,rows),expected=plus(sub(plus(opening,f.income),f.expense),plus(f.refund,f.fx));
 const stale=!!saved&&['opening','income','expense','refund','fx','overseas'].some(k=>CS.some(c=>saved[k][c]!==({opening,...f})[k][c]));
 return {...f,opening,expected,saved,stale,delta:saved?sub(saved.actual,expected):null};
}
const txt=(id,v)=>{$(id).textContent=v;};
function amt(id,v,c='CNY',sign=false){const n=$(id);n.textContent=sign?signed(v,c):money(v,c);n.classList.remove('pool-positive','pool-negative');if(sign&&v!==0)n.classList.add(v>0?'pool-positive':'pool-negative');}
function showError(msg){txt('poolError',msg);$('poolError').hidden=!msg;}
function updateStart(){try{amt('poolStartTotal',total(readVec('poolStart')));}catch{txt('poolStartTotal','—');}txt('poolSetupHint',monthText($('poolStartMonth').value)+'1日期初盘点；此前流水不纳入新版。');}
function openingEditError(msg){txt('poolOpeningEditError',msg);$('poolOpeningEditError').hidden=!msg;}
function updateOpeningEdit(){
 openingEditError('');
 try{amt('poolEditTotal',total(readVec('poolEdit')));}
 catch{txt('poolEditTotal','—');}
}
function closeOpeningEdit(){
 openingEditRaw=null;$('poolOpeningEditForm').hidden=true;
 $('poolEditOpening').setAttribute('aria-expanded','false');openingEditError('');
}
function openOpeningEdit(){
 if(!state)return;
 openingEditRaw=raw;
 for(const c of CS)$('poolEdit'+c).value=(state.opening[c]/100).toFixed(2);
 txt('poolOpeningEditDate',monthText(state.startMonth)+'1日 · 首次盘点原币余额');
 txt('poolOpeningEditHint',state.closes.length?'只更正首次盘点，不新增收支。已结算的首月将提示重新核对，已确认的实际期末余额保持不变。':'只更正首次盘点，不新增收支；账面余额及净资产自动重算。');
 $('poolOpeningEditNotice').hidden=true;
 $('poolOpeningEditForm').hidden=false;$('poolEditOpening').setAttribute('aria-expanded','true');
 updateOpeningEdit();$('poolOpeningEditForm').scrollIntoView?.({block:'nearest'});
}
function updatePoolDateDisplays(){
 for(const id of ['poolFxDate','poolOtherDate']){
  const date=$(id).value,display=$(id+'Display'),valid=validDay(date);
  display.textContent=valid?date.slice(0,4)+'年'+Number(date.slice(5,7))+'月'+Number(date.slice(8,10))+'日':'选择日期';
  display.classList.toggle('is-placeholder',!valid);
 }
}
function updateFx(){try{const a=parse($('poolFxMzn').value);if(!a||a%10)throw Error();amt('poolFxPreview',($('poolDirection').value==='buy'?-1:1)*a/10,'CNY',true);}catch{txt('poolFxPreview','—');}}
function updatePreview(){
 const el=$('poolDeltaList');el.replaceChildren();
 if(!state||!selected)return;
 try{const d=details(selected,projectRows()),a=readVec('poolActual'),delta=sub(a,d.expected);amt('poolResult',total(delta),'CNY',true);for(const c of CS){const n=document.createElement('div');n.className='pool-delta-line';n.textContent=c+' '+signed(delta[c],c);el.append(n);}txt('poolResultLabel',d.saved&&!d.stale&&CS.every(c=>a[c]===d.saved.actual[c])?'已确认盘点差额（CNY）':'待核对差额（CNY）');}
 catch{txt('poolResult','—');}
}
function listOps(){
 for(const [kind,id] of [['fx','poolFxList'],['other','poolOtherList']]){
 const el=$(id);el.replaceChildren();
 const rows=state.ops.filter(o=>o.date.slice(0,7)===selected&&o.kind===kind).sort((a,b)=>b.date.localeCompare(a.date));
 for(const o of rows){const wrap=document.createElement('div');wrap.className='pool-op-row';const body=document.createElement('div'),line=document.createElement('strong'),small=document.createElement('small');
 line.textContent=kind==='fx'?(o.direction==='buy'?'买入 ':'卖出 ')+money(o.amount,'MZN')+' / '+money(o.amount/10): (o.type==='income'?'+':'−')+money(o.amount,o.currency);
 small.textContent=o.date+(o.note?' · '+o.note:'');body.append(line,small);wrap.append(body);
 const actions=document.createElement('div');actions.className='pool-op-actions';
 for(const action of ['编辑','删除']){const btn=document.createElement('button');btn.type='button';btn.textContent=action;btn.className='soft-btn';btn.addEventListener('click',()=>{try{
 if(action==='删除'){if(!confirm('删除该笔流水？受影响的月结会提示重新核对。'))return;save({...state,ops:state.ops.filter(x=>x.id!==o.id)});resetOp(kind);paint();return;}
 if(kind==='fx'){fxEdit=o.id;$('poolFxDate').value=o.date;updatePoolDateDisplays();$('poolDirection').value=o.direction;$('poolFxMzn').value=o.amount/100;updateFx();txt('poolFxSave','保存兑换修改');}
 else{otherEdit=o.id;$('poolOtherDate').value=o.date;updatePoolDateDisplays();$('poolOtherCurrency').value=o.currency;$('poolOtherType').value=o.type;$('poolOtherAmount').value=o.amount/100;$('poolOtherNote').value=o.note; }
 }catch(e){alert(e.message);}});actions.append(btn);}wrap.append(actions);el.append(wrap);}
 }
}
function resetOp(kind){if(kind==='fx'){fxEdit=null;$('poolFxMzn').value='';$('poolFxDate').value=today();updatePoolDateDisplays();txt('poolFxSave','确认兑换');updateFx();}else{otherEdit=null;$('poolOtherAmount').value='';$('poolOtherDate').value=today();updatePoolDateDisplays();$('poolOtherNote').value='';}}
function history(rows){
 const el=$('poolHistory');el.replaceChildren();txt('poolHistoryCount',state.closes.length+' 个月');
 if(!state.closes.length){const p=document.createElement('p');p.textContent='首次盘点结算后自动保存历史记录。';el.append(p);return;}
 for(const r of [...state.closes].reverse()){const d=details(r.month,rows),b=document.createElement('button');b.type='button';b.className='pool-history-row';for(const value of [monthText(r.month),money(total(r.actual)),d.stale?'待重新核对':signed(total(d.delta))]){const span=document.createElement('span'),strong=document.createElement('strong');strong.textContent=value;span.append(strong);b.append(span);}b.addEventListener('click',()=>{selected=r.month;lastMonth=null;paint();});el.append(b);}
}
function paint(){
 if(!ready)return;const rows=projectRows();showError(error||fundingError||(assetPending?'资产联动待核对：'+assetPending.reason:''));$('poolSetup').hidden=!!state||!!error;$('poolMain').hidden=!state;$('poolExport').disabled=!state;
 if(!state){txt('poolHomeValue',error?'需要核对数据':'尚未初始化');txt('poolHomeNote','分币种录入期初余额');notifyAssets();return;}
 const open=openMonth(),now=todayMonth();if(!selected||selected<state.startMonth||selected>open)selected=open;
 const d=details(selected,rows),home=details(open,rows),shown=d.saved?d.saved.actual:d.expected;
 let live=home.expected;for(let m=shift(open,1);m<=now;m=shift(m,1)){const f=flow(m,rows);live=plus(sub(plus(live,f.income),f.expense),plus(f.refund,f.fx));}
 txt('poolHomeValue',money(total(live)));txt('poolHomeNote',monthText(now)+(open<now?' · 有历史月份待结算':open>now?' · 待启用':' · 固定汇率折算'));
 txt('poolMonth',monthText(selected));txt('poolMonthStatus',d.saved?(d.stale?'流水已变更 · 待重新核对':'已结算'):selected<now?'等待盘点':selected>now?'待启用':'进行中');
 $('poolPrev').disabled=selected<=state.startMonth;$('poolNext').disabled=selected>=open;
 txt('poolBalanceLabel',d.saved?'实际期末资金总额 · CNY':'账面资金总额 · CNY');amt('poolBalance',total(shown));txt('poolBalanceNote',d.saved?'实际余额自动结转下月':(selected<now?'截至所选月末 · ':'')+'固定内部汇率 · 不含未结算损益'+(CS.some(c=>shown[c]<0)?' · 有币种余额为负，请核对':''));
 for(const c of CS){amt('poolBal'+c,shown[c],c);const v=zero();v[c]=shown[c];txt('poolEq'+c,'折合 '+money(total(v)));}
 amt('poolOpening',total(d.opening));amt('poolFlowIncome',total(d.income),'CNY',true);amt('poolFlowSpend',-total(d.expense),'CNY',true);amt('poolFlowRefund',total(d.refund),'CNY',true);amt('poolOverseasSpend',-total(d.overseas),'CNY',true);amt('poolHousingSpend',-total(d.housing),'CNY',true);amt('poolExpected',total(d.expected));
 const sig=JSON.stringify([selected,d.opening,d.income,d.expense,d.refund,d.fx,d.overseas,d.saved?.confirmedAt]);
 if(lastMonth!==selected){for(const c of CS)$('poolActual'+c).value=d.saved?String(d.saved.actual[c]/100):'';lastMonth=selected;}
 if(lastSignature!==sig){$('poolConfirm').checked=false;lastSignature=sig;}
 txt('poolActualLabel',monthText(shift(selected,1))+'1日实际原币余额；逐项填写，零余额填0。');txt('poolCloseBadge',d.saved?(d.stale?'需重新核对':'已结算'):'待结算');
 const blocked=assetPending&&selected>=assetPending.date.slice(0,7);const eligible=selected<now&&ledgerReady&&!fundingError&&!blocked;
 $('poolCloseBtn').disabled=!eligible;$('poolConfirm').disabled=!eligible;txt('poolCloseBtn',d.saved?'确认更正本月结算':'确认盘点并结转');
 txt('poolCloseHint',fundingError?'请先核对海外、应收及资产数据。':blocked?'请先补齐公积金缴存或还款更正。':!ledgerReady?'正在读取国内流水。':!eligible?'次月1日后方可确认盘点。':d.saved?'更正将影响下一月期初，后续结算需核对。':'盘点差额须排除漏记收支，人民币差额才可能归入投资收益。');
 txt('poolResultNote',d.stale?'历史流水已变化，需要重新核对。':'实际原币余额减预计原币余额；按固定汇率折算。');updatePreview();listOps();history(rows);notifyAssets();
}
function addOp(o,edit){if(!validOp(o,state.startMonth))throw Error('请录入资金池启用后已发生的日期及有效金额；换汇须精确到人民币分（莫币金额为0.10的倍数）。');save({...state,ops:[...state.ops.filter(x=>x.id!==edit),o]});selected=openMonth();paint();if(o.date.slice(0,7)>selected)alert('流水已保存。完成此前月份盘点后，可在对应月份查看。首页总额已包含该流水。');}
function init(){
 if(ready)return;ready=true;load();
 const start=$('poolStartMonth'),now=todayMonth(),def=legacy?.month??(now<'2027-01'?'2027-01':now);
 const from=legacy&&legacy.month<shift(now,-24)?legacy.month:shift(now,-24);
 for(let m=from;m<=shift(now,12);m=shift(m,1)){const o=document.createElement('option');o.value=m;o.textContent=monthText(m);start.append(o);}
 start.value=def;
 if(legacy){$('poolMigration').hidden=false;txt('poolMigration','检测到 V0.3.4 单币种资金池。旧数据原样保留；请按实际币种拆分新版起始月余额。旧账参考 '+money(legacy.balance)+(legacy.count?'，旧版 '+legacy.count+' 个已结算月不并入新版。':''));$('poolStartCNY').value=legacy.balance/100;}
 start.addEventListener('change',updateStart);for(const c of CS)$('poolStart'+c).addEventListener('input',updateStart);updateStart();
 $('poolSetup').addEventListener('submit',e=>{e.preventDefault();try{if(state||!validMonth(start.value))throw Error('资金池已建立或月份无效。');const opening=readVec('poolStart');if(!confirm('确认 '+monthText(start.value)+'1日三币种期初，折合 '+money(total(opening))+'？'))return;save({version:2,startMonth:start.value,opening,closes:[],ops:[]});selected=openMonth();paint();}catch(e){alert(e.message);}});
 $('poolPrev').onclick=()=>{if(state&&selected>state.startMonth){selected=shift(selected,-1);paint();}};$('poolNext').onclick=()=>{if(state&&selected<openMonth()){selected=shift(selected,1);paint();}};
 resetOp('fx');resetOp('other');for(const id of ['poolFxDate','poolOtherDate']){ $(id).addEventListener('input',updatePoolDateDisplays);$(id).addEventListener('change',updatePoolDateDisplays); }$('poolDirection').addEventListener('change',updateFx);$('poolFxMzn').addEventListener('input',updateFx);
 $('poolExchangeForm').addEventListener('submit',e=>{e.preventDefault();try{const a=parse($('poolFxMzn').value);addOp({id:fxEdit||uid(),kind:'fx',date:$('poolFxDate').value,direction:$('poolDirection').value,amount:a},fxEdit);resetOp('fx');}catch(e){alert(e.message);}});
 $('poolOtherForm').addEventListener('submit',e=>{e.preventDefault();try{addOp({id:otherEdit||uid(),kind:'other',date:$('poolOtherDate').value,currency:$('poolOtherCurrency').value,type:$('poolOtherType').value,amount:parse($('poolOtherAmount').value),note:$('poolOtherNote').value.trim()},otherEdit);resetOp('other');}catch(e){alert(e.message);}});
 for(const c of CS)$('poolActual'+c).addEventListener('input',()=>{$('poolConfirm').checked=false;updatePreview();});
 $('poolCloseForm').addEventListener('submit',e=>{e.preventDefault();try{const rows=projectRows();if(!state||!ledgerReady||fundingError||(assetPending&&selected>=assetPending.date.slice(0,7))||selected>=todayMonth()||!$('poolConfirm').checked)throw Error('请核对全部流水，次月1日后才可确认。');const actual=readVec('poolActual'),d=details(selected,rows),item={month:selected,actual,opening:d.opening,income:d.income,expense:d.expense,refund:d.refund,fx:d.fx,overseas:d.overseas,confirmedAt:new Date().toISOString()};const closes=[...state.closes],i=closes.findIndex(x=>x.month===selected);if(i>=0){if(!confirm('确认更正结算？后续受影响月份需重新核对。'))return;closes[i]=item;}else{if(selected!==openMonth())throw Error('请按时间顺序盘点。');closes.push(item);}save({...state,closes});selected=i<0?openMonth():selected;lastMonth=null;paint();}catch(e){alert(e.message);}});
 $('poolEditOpening').onclick=()=>{if($('poolOpeningEditForm').hidden)openOpeningEdit();else closeOpeningEdit();};
 $('poolOpeningEditForm').hidden=true;
 for(const c of CS)$('poolEdit'+c).addEventListener('input',updateOpeningEdit);
 $('poolOpeningEditCancel').onclick=closeOpeningEdit;
 $('poolOpeningEditForm').addEventListener('submit',e=>{e.preventDefault();try{
   if(!state||$('poolOpeningEditForm').hidden||openingEditRaw!==raw)throw Error('资金池数据已变化，请取消后重新打开编辑。');
   const op=readVec('poolEdit');const changed=CS.some(c=>op[c]!==state.opening[c]);
   if(changed)save({...state,opening:op});
   closeOpeningEdit();paint();
   txt('poolOpeningEditNotice',changed?(state.closes.length?'已保存三币种期初余额。请核对受影响的首次月结。':'已保存三币种期初余额，账面余额已更新。'):'期初余额未变化。');
   $('poolOpeningEditNotice').hidden=false;
 }catch(e){openingEditError(e.message);}});
 $('poolExport').onclick=()=>{if(!state)return;const blob=new Blob([JSON.stringify({app:'VascontaFundPool',...state},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Vasconta_多币种资金池_'+today()+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);};
 $('poolImport').addEventListener('change',async e=>{try{const f=e.target.files[0];if(!f)return;if(f.size>20*1024*1024)throw Error('文件过大。');const x=JSON.parse(await f.text());if(x.app!=='VascontaFundPool')throw Error('请选择资金池备份。');const next=validate(x);if(!confirm('恢复将替换新版资金池数据，不改变国内、海外及旧版资金池。确认？'))return;save(next,true);closeOpeningEdit();$('poolOpeningEditNotice').hidden=true;selected=openMonth();lastMonth=null;paint();}catch(e){alert('恢复失败：'+e.message);}finally{e.target.value='';}});
 window.addEventListener('storage',e=>{if(e.key===KEY){closeOpeningEdit();$('poolOpeningEditNotice').hidden=true;load();selected=null;lastMonth=null;paint();}});
 window.addEventListener('vasconta:overseas-changed',paint);window.addEventListener('vasconta:assets-changed',paint);window.addEventListener('vasconta:receivables-changed',paint);
 paint();
}
window.VascontaPool={getBalance(){if(!state)return {initialized:false};return liveBalance(projectRows());},render(items){records=Array.isArray(items)?items:[];ledgerReady=true;init();paint();},onViewChange(view){if(view==='pool'){init();paint();}}};
window.addEventListener('DOMContentLoaded',init);
})();
