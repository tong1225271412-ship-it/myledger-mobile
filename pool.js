/* VASCONTA V0.3.4 – single pooled balance; no account or trade tracking. */
(() => {
  'use strict';
  const KEY='vasconta-fund-pool-v1', LIMIT=1e12;
  const $=id=>document.getElementById(id);
  const monthKey=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');
  const todayMonth=()=>monthKey(new Date());
  const today=()=>{const d=new Date();return monthKey(d)+'-'+String(d.getDate()).padStart(2,'0');};
  const validMonth=m=>typeof m==='string'&&/^(20\d\d)-(0[1-9]|1[0-2])$/.test(m);
  const shift=(m,n)=>monthKey(new Date(Number(m.slice(0,4)),Number(m.slice(5))-1+n,1,12));
  const money=c=>'¥'+(c/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
  const signed=c=>c===0?money(0):(c>0?'+':'−')+money(Math.abs(c));
  const monthText=m=>Number(m.slice(0,4))+'年'+Number(m.slice(5))+'月';
  const validCents=c=>Number.isSafeInteger(c)&&c>=0&&c<=LIMIT;
  function parse(raw) {
    const s=String(raw).replace(/[¥￥,，\s]/g,'');
    if(!/^\d+(\.\d{1,2})?$/.test(s))throw Error('请输入非负金额，最多保留两位小数。');
    const [a,b='']=s.split('.'),c=Number(a)*100+Number((b+'00').slice(0,2));
    if(!validCents(c))throw Error('金额超出允许范围。');
    return c;
  }
  function validate(x){
    if(!x||x.version!==1||!validMonth(x.startMonth)||!validCents(x.openingCents)||!Array.isArray(x.closes)||x.closes.length>900)throw Error('资金池备份格式不正确。');
    let m=x.startMonth;
    const closes=x.closes.map(c=>{
      if(!c||c.month!==m||!validCents(c.actualCents)||!validCents(c.openingCents)||!['income','expense','refund'].every(k=>validCents(c[k]))||typeof c.confirmedAt!=='string'||c.month>=todayMonth())throw Error('结算记录不连续、日期或金额无效。');
      m=shift(m,1);
      return {month:c.month,actualCents:c.actualCents,openingCents:c.openingCents,income:c.income,expense:c.expense,refund:c.refund,confirmedAt:c.confirmedAt};
    });
    return {version:1,startMonth:x.startMonth,openingCents:x.openingCents,closes};
  }
  let state=null,raw=null,error='',records=[],selected=null,lastInputMonth=null,lastSignature='',ready=false,ledgerReady=false;
  function load(){
    try{raw=localStorage.getItem(KEY);state=raw===null?null:validate(JSON.parse(raw));error='';}
    catch(e){state=null;error='无法读取资金池：'+e.message+'。请勿清除数据；可使用已知正常的备份恢复。';}
  }
  function save(next,allowRecover=false){
    const checked=validate(next);
    if(error&&!allowRecover)throw Error('现有数据无法读取，请先恢复备份。');
    if(localStorage.getItem(KEY)!==raw)throw Error('另一页面已更新资金池，请刷新后重试。');
    const data=JSON.stringify(checked);localStorage.setItem(KEY,data);
    raw=data;state=checked;error='';
  }
  function openMonth(){return shift(state.startMonth,state.closes.length);}
  function flow(m){
    const current=today();
    const f={income:0,expense:0,refund:0};
    for(const r of records){
      if(typeof r.txnDate!=='string'||r.txnDate.slice(0,7)!==m||r.txnDate>current||!validCents(r.amountCents)||!Object.hasOwn(f,r.txnType))continue;
      f[r.txnType]+=r.amountCents;
    }
    return f;
  }
  function details(m){
    const idx=state.closes.findIndex(c=>c.month===m);
    const pos=idx<0?state.closes.length:idx, saved=idx<0?null:state.closes[idx];
    const opening=pos===0?state.openingCents:state.closes[pos-1].actualCents;
    const f=flow(m), expected=opening+f.income-f.expense+f.refund;
    const stale=!!saved&&(saved.openingCents!==opening||['income','expense','refund'].some(k=>saved[k]!==f[k]));
    return {...f,opening,expected,saved,stale,profit:saved?saved.actualCents-expected:null};
  }
  function txt(id,v){$(id).textContent=v;}
  function amount(id,v,sign=false){const node=$(id);node.textContent=sign?signed(v):money(v);node.classList.remove('pool-positive','pool-negative');if(sign&&v!==0)node.classList.add(v>0?'pool-positive':'pool-negative');}
  function status(msg){txt('poolError',msg);$('poolError').hidden=!msg;}
  function updatePreview(){
    if(!state||!selected)return;
    const d=details(selected), node=$('poolResult');
    try{const a=parse($('poolActual').value);amount('poolResult',a-d.expected,true);}
    catch{node.textContent='—';node.classList.remove('pool-positive','pool-negative');}
    txt('poolResultLabel',d.saved&&!d.stale&&$('poolActual').value===String(d.saved.actualCents/100)?'已确认投资损益':'待核对投资损益');
  }
  function fillHistory(){
    const parent=$('poolHistory');parent.replaceChildren();
    txt('poolHistoryCount',state.closes.length+' 个月');
    if(!state.closes.length){const p=document.createElement('div');p.className='empty-state';p.textContent='完成首次月度盘点后，结算记录将显示在这里。';parent.append(p);return;}
    const head=document.createElement('div');head.className='pool-history-row';for(const name of ['结算月份','实际期末余额','投资损益']){const s=document.createElement('span');const small=document.createElement('small');small.textContent=name;s.append(small);head.append(s);}parent.append(head);
    for(const c of [...state.closes].reverse()){
      const d=details(c.month),btn=document.createElement('button');btn.type='button';btn.className='pool-history-row';btn.setAttribute('aria-label',monthText(c.month)+'结算详情');
      for(const [i,value] of [monthText(c.month),money(c.actualCents),d.stale?'待重新核对':signed(d.profit)].entries()){
        const span=document.createElement('span'),strong=document.createElement('strong');strong.textContent=value;span.append(strong);
        if(i===2)strong.className=d.stale?'pool-stale':d.profit>0?'pool-positive':d.profit<0?'pool-negative':'';
        btn.append(span);
      }
      btn.addEventListener('click',()=>{selected=c.month;lastInputMonth=null;paint();$('poolMonth').scrollIntoView({block:'nearest'});});parent.append(btn);
    }
  }
  function paint(){
    if(!ready)return;status(error);
    $('poolSetup').hidden=!!state||!!error;
    $('poolMain').hidden=!state;
    $('poolExport').disabled=!state;
    if(!state){txt('poolHomeValue',error?'需要核对数据':'尚未初始化');txt('poolHomeNote','录入期初资金，开始月度结算');return;}
    const open=openMonth();
    if(!selected||selected<state.startMonth||selected>open)selected=open;
    const d=details(selected), home=details(open), now=todayMonth();
    txt('poolHomeValue',money(home.expected));
    txt('poolHomeNote',monthText(open)+(open<now?' · 待结算月份':open>now?' · 待启用':' · 未含未结算投资损益'));
    txt('poolMonth',monthText(selected));
    txt('poolMonthStatus',d.saved?(d.stale?'流水已变更 · 待重新核对':'已结算'):selected<now?'等待月末盘点':selected>now?'待启用':'进行中');
    $('poolPrev').disabled=selected<=state.startMonth;$('poolNext').disabled=selected>=open;
    txt('poolBalanceLabel',d.saved?'实际期末资金总额':'账面资金总额');
    amount('poolBalance',d.saved?d.saved.actualCents:d.expected);
    txt('poolBalanceNote',d.saved?'下月期初沿用此实际盘点金额':selected<now?'待录入次月月初实际余额':'不含尚未结算的投资损益');
    amount('poolIncome',d.income);amount('poolExpense',d.expense-d.refund);
    amount('poolOpening',d.opening);amount('poolFlowIncome',d.income,true);amount('poolFlowSpend',-d.expense,true);amount('poolFlowRefund',d.refund,true);amount('poolExpected',d.expected);
    const signature=JSON.stringify([selected,d.opening,d.income,d.expense,d.refund,d.saved?.confirmedAt]);
    if(lastInputMonth!==selected){$('poolActual').value=d.saved?String(d.saved.actualCents/100):'';lastInputMonth=selected;}
    if(signature!==lastSignature){$('poolConfirm').checked=false;lastSignature=signature;}
    txt('poolActualLabel',monthText(shift(selected,1))+'1日实际资金总额（元）');
    txt('poolCloseBadge',d.saved?(d.stale?'需重新核对':'已结算'):'待结算');
    const eligible=selected<now&&ledgerReady;
    $('poolCloseBtn').disabled=!eligible;
    $('poolConfirm').disabled=!eligible;
    txt('poolCloseBtn',d.saved?'确认更正本月结算':'确认结算并结转');
    txt('poolCloseHint',!ledgerReady?'正在读取现有流水。':!eligible?'可预览差额；最早在次月1日正式结算。':d.saved?'更正实际余额会自动影响下个月期初；如后续已结算，须重新核对。':'确认后自动将实际金额结转为下个月期初余额。');
    $('poolResultNote').textContent=d.stale?'流水或期初发生变化，原已确认损益需要重新核对。':'实际期末余额 − 预计期末余额';
    updatePreview();fillHistory();
  }
  function init(){
    if(ready)return;ready=true;load();
    const start=$('poolStartMonth'), now=todayMonth(), def=now<'2027-01'?'2027-01':now;
    for(let m=shift(now,-24);m<=shift(now,12);m=shift(m,1)){const opt=document.createElement('option');opt.value=m;opt.textContent=monthText(m);start.append(opt);}
    start.value=def;
    const hint=()=>txt('poolSetupHint','盘点时点：'+monthText(start.value)+'1日；此前流水不计入资金池。');
    start.addEventListener('change',hint);hint();
    $('poolSetup').addEventListener('submit',e=>{e.preventDefault();try{if(state)throw Error('资金池已经建立。');if(!validMonth(start.value))throw Error('请选择有效起始月份。');const c=parse($('poolStartAmount').value);if(!confirm('确认 '+monthText(start.value)+'1日期初资金为 '+money(c)+'？'))return;save({version:1,startMonth:start.value,openingCents:c,closes:[]});selected=openMonth();lastInputMonth=null;paint();}catch(e){alert(e.message);}});
    $('poolPrev').addEventListener('click',()=>{if(state&&selected>state.startMonth){selected=shift(selected,-1);paint();}});
    $('poolNext').addEventListener('click',()=>{if(state&&selected<openMonth()){selected=shift(selected,1);paint();}});
    $('poolActual').addEventListener('input',()=>{$('poolConfirm').checked=false;updatePreview();});
    $('poolCloseForm').addEventListener('submit',e=>{e.preventDefault();try{
      if(!ledgerReady||!state||selected>=todayMonth()||selected>openMonth())throw Error('尚有未到期或未结算月份。');
      if(!$('poolConfirm').checked)throw Error('请先确认已完整核对收支。');
      const c=parse($('poolActual').value),d=details(selected);
      const item={month:selected,actualCents:c,openingCents:d.opening,income:d.income,expense:d.expense,refund:d.refund,confirmedAt:new Date().toISOString()};
      const closes=[...state.closes], i=closes.findIndex(x=>x.month===selected);
      if(i>=0){if(!confirm('确认更正 '+monthText(selected)+' 结算？后续有变动的结算将标记为待重新核对。'))return;closes[i]=item;}else{if(selected!==openMonth())throw Error('请按月份顺序结算。');closes.push(item);}
      save({...state,closes});selected=i<0?openMonth():selected;lastInputMonth=null;lastSignature='';paint();
      window.scrollTo(0,0);
    }catch(e){alert(e.message);}});
    $('poolEditOpening').addEventListener('click',()=>{try{
      if(!state)return;
      const value=prompt(monthText(state.startMonth)+'1日期初资金（元）\n修改后首月已结算损益可能需重新核对。',String(state.openingCents/100));
      if(value===null)return;const c=parse(value);if(c===state.openingCents)return;
      if(!confirm('确认将期初资金更正为 '+money(c)+'？'))return;
      save({...state,openingCents:c});paint();
    }catch(e){alert(e.message);}});
    $('poolExport').addEventListener('click',()=>{if(!state)return;const blob=new Blob([JSON.stringify({app:'VascontaFundPool',...state},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Vasconta_资金池备份_'+today()+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);});
    $('poolImport').addEventListener('change',async e=>{try{const f=e.target.files[0];if(!f)return;if(f.size>1024*1024)throw Error('备份文件过大。');const x=JSON.parse(await f.text());if(x.app!=='VascontaFundPool')throw Error('请选择资金池专用 JSON 备份。');const next=validate(x);if(!confirm('恢复将替换当前资金池盘点及结算数据，不改变原收支流水。请先导出当前资金池备份。继续？'))return;save(next,true);selected=openMonth();lastInputMonth=null;lastSignature='';paint();}catch(e){alert('恢复失败：'+e.message);}finally{e.target.value='';}});
    window.addEventListener('storage',e=>{if(e.key===KEY){load();selected=null;lastInputMonth=null;lastSignature='';paint();}});
    paint();
  }
  window.VascontaPool={render(items){records=Array.isArray(items)?items:[];ledgerReady=true;init();paint();},onViewChange(view){if(view==='pool'){init();paint();}}};
  document.addEventListener('DOMContentLoaded',init);
})();
