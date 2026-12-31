/* VASCONTA V0.1.8 · 消费分类金额与逐笔明细。只读交易数据。 */
(()=>{
'use strict';
const get = id => document.getElementById(id);
const money = cents => `${cents<0?'−':''}¥${(Math.abs(cents)/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
const compact = cents => (cents/100).toLocaleString('zh-CN',{maximumFractionDigits:0});
const z = n => String(n).padStart(2,'0');
const iso = date => `${date.getFullYear()}-${z(date.getMonth()+1)}-${z(date.getDate())}`;
const addDays = (d,n) => new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
const safe = text => String(text??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const colors = ['#166cff','#12cbb5','#ffbb61','#956bff','#4ea9ec','#f27ead','#9aaec6','#38b28f','#f29d55','#7069d7','#1fa89b','#e2b94d'];
const excludedKey='myledger-analytics-excluded-v1';
const budgetKey='myledger-analytics-budgets-v1';
const customKey='vasconta-custom-range-v1';
let period='week',mode='all',cursor=new Date(),latest=[],ready=false;
let categoryRows=[],categoryItems=[],expandedCategory=null;
const readJson=(key,fallback)=>{try{const v=JSON.parse(localStorage.getItem(key));return v&&typeof v==='object'?v:fallback;}catch{return fallback;}};
function parseLocalDate(value){
  const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value||'');
  if(!match)return null;
  const day=new Date(Number(match[1]),Number(match[2])-1,Number(match[3]));
  return iso(day)===value?day:null;
}
const storedCustom=readJson(customKey,{});
let customFrom=parseLocalDate(storedCustom.from)||new Date();
let customTo=parseLocalDate(storedCustom.to)||new Date();
if(customFrom>customTo)customFrom=new Date(customTo);
let excluded = readJson(excludedKey,['驾照专项']);
if(!Array.isArray(excluded))excluded=['驾照专项'];
let budgets = readJson(budgetKey,{});
if(Array.isArray(budgets))budgets={};
function bounds(anchor,type=period){
  if(type==='custom')return {from:customFrom,to:customTo,first:iso(customFrom),last:iso(customTo)};
  const y=anchor.getFullYear(),m=anchor.getMonth();
  let from,to;
  if(type==='week'){from=addDays(anchor,-(anchor.getDay()+6)%7);to=addDays(from,6);}
  if(type==='month'){from=new Date(y,m,1);to=new Date(y,m+1,0);}
  if(type==='year'){from=new Date(y,0,1);to=new Date(y,11,31);}
  return {from,to,first:iso(from),last:iso(to)};
}
function shiftDate(anchor,units,type=period){
  if(type==='week')return addDays(anchor,units*7);
  if(type==='month')return new Date(anchor.getFullYear(),anchor.getMonth()+units,1);
  if(type==='custom')return anchor;
  return new Date(anchor.getFullYear()+units,0,1);
}
function countDays(from,to){return Math.max(1,Math.round((Date.UTC(to.getFullYear(),to.getMonth(),to.getDate())-Date.UTC(from.getFullYear(),from.getMonth(),from.getDate()))/86400000)+1);}
function periodName(b){
  if(period==='custom'){
    const label=date=>`${date.getFullYear()}年${date.getMonth()+1}月${date.getDate()}日`;
    return b.first===b.last?`${label(b.from)} · 当天`:`${label(b.from)} — ${label(b.to)}`;
  }
  if(period==='week')return `${b.from.getFullYear()===b.to.getFullYear()?'':b.from.getFullYear()+'年'}${b.from.getMonth()+1}/${b.from.getDate()} – ${b.to.getMonth()+1}/${b.to.getDate()}`;
  if(period==='month')return `${b.from.getFullYear()}年${b.from.getMonth()+1}月`;
  return `${b.from.getFullYear()}年`;
}
function filteredRecords(rows){return mode==='all'?rows:rows.filter(r=>!(r.txnType==='expense'||r.txnType==='refund')||!excluded.includes(r.category));}
const net = r => r.txnType==='expense'?r.amountCents:r.txnType==='refund'?-r.amountCents:0;
function aggregate(rows){return {net:rows.reduce((n,r)=>n+net(r),0),income:rows.reduce((n,r)=>n+(r.txnType==='income'?r.amountCents:0),0),expenses:rows.filter(r=>r.txnType==='expense'),refunds:rows.filter(r=>r.txnType==='refund')};}
function dataForRange(rows,b){return rows.filter(r=>r.txnDate>=b.first&&r.txnDate<=b.last);}
function samePeriodData(rows,b,elapsed){
  if(period==='custom'){
    const duration=countDays(b.from,b.to),prevTo=addDays(b.from,-1),prevFrom=addDays(b.from,-duration);
    const prev={from:prevFrom,to:prevTo,first:iso(prevFrom),last:iso(prevTo)};
    return {range:prev,values:aggregate(dataForRange(rows,prev))};
  }
  const prev=bounds(shiftDate(b.from,-1));
  const last = elapsed===null ? prev.to : addDays(prev.from,Math.min(elapsed,countDays(prev.from,prev.to))-1);
  const end=last>prev.to?prev.to:last;
  return {range:prev,values:aggregate(rows.filter(r=>r.txnDate>=prev.first&&r.txnDate<=iso(end)))};
}
function trendPoints(rows,b){
  if(period==='custom'){
    const duration=countDays(b.from,b.to);
    const step=duration<=31?1:duration<=186?7:duration<=730?30:duration<=2555?90:Math.ceil(duration/24);
    const result=[];
    for(let offset=0;offset<duration;offset+=step){
      const from=addDays(b.from,offset),to=addDays(b.from,Math.min(duration-1,offset+step-1));
      const totals=aggregate(dataForRange(rows,{first:iso(from),last:iso(to)}));
      const label=duration===1?'当天':`${from.getMonth()+1}/${from.getDate()}`;
      result.push({label,net:totals.net,income:totals.income});
    }
    return result;
  }
  const result=[];let labels=[],length=0;
  if(period==='week')length=7;
  if(period==='month')length=b.to.getDate();
  if(period==='year')length=12;
  for(let i=0;i<length;i++){
    const start=period==='year'?new Date(b.from.getFullYear(),i,1):addDays(b.from,i);
    const end=period==='year'?new Date(b.from.getFullYear(),i+1,0):start;
    const d=dataForRange(rows,{first:iso(start),last:iso(end)});
    const totals=aggregate(d);
    const label=period==='week'?'一二三四五六日'[i]:period==='month'?`${i+1}日`:`${i+1}月`;
    result.push({label,net:totals.net,income:totals.income});
  }
  return result;
}
function svgLineChart(points){
  const W=680,H=260,L=53,R=16,T=17,B=38,plotW=W-L-R,plotH=H-T-B;
  const all=points.flatMap(p=>[p.net,p.income,0]);
  const rawMax=Math.max(0,...all),rawMin=Math.min(0,...all);
  let max=rawMax>0?rawMax*1.13:10000,min=rawMin<0?rawMin*1.13:0;
  if(max-min<1000)max=min+1000;
  const x=i=>L+(points.length===1?plotW/2:i*plotW/(points.length-1));
  const y=n=>T+(max-n)/(max-min)*plotH;
  const segments=values=>values.map((v,i)=>`${i?'L':'M'}${x(i).toFixed(2)} ${y(v).toFixed(2)}`).join(' ');
  const spendPath=segments(points.map(p=>p.net));
  const incomePath=segments(points.map(p=>p.income));
  const zeroY=y(0);
  const area=spendPath+` L${x(points.length-1).toFixed(2)} ${zeroY.toFixed(2)} L${x(0).toFixed(2)} ${zeroY.toFixed(2)} Z`;
  const grid=Array.from({length:5},(_,i)=>{
    const val=min+(max-min)*(4-i)/4,yy=y(val);
    return `<line x1="${L}" x2="${W-R}" y1="${yy}" y2="${yy}" stroke="#dce8f7" stroke-dasharray="4 5"/><text x="${L-9}" y="${yy+4}" text-anchor="end" fill="#8298b7" font-size="12">${safe(compact(Math.round(val)))}</text>`;
  }).join('');
  const indexSet=new Set(points.map((p,i)=>i).filter(i=>points.length<=12 || i===0||i===points.length-1||i%Math.ceil(points.length/6)===0));
  const labels=points.map((p,i)=>indexSet.has(i)?`<text x="${x(i)}" y="${H-8}" text-anchor="middle" fill="#8396b2" font-size="12">${safe(p.label)}</text>`:'').join('');
  const circles=points.map((p,i)=>`<circle cx="${x(i)}" cy="${y(p.net)}" r="${points.length>16?2.5:4.2}" fill="#1676ff" stroke="white" stroke-width="${points.length>16?1:2}"><title>${safe(p.label)} · 净消费 ${safe(money(p.net))}</title></circle>`).join('');
  const single=points.length===1;
  const singleMarks=single?`<line x1="${x(0)-28}" x2="${x(0)-28}" y1="${zeroY}" y2="${y(points[0].net)}" stroke="#1676ff" stroke-width="22" stroke-linecap="round" opacity=".78"/><line x1="${x(0)+28}" x2="${x(0)+28}" y1="${zeroY}" y2="${y(points[0].income)}" stroke="#11baa8" stroke-width="22" stroke-linecap="round" opacity=".78"/><text x="${x(0)}" y="${Math.max(13,Math.min(y(points[0].net),y(points[0].income))-15)}" text-anchor="middle" fill="#2468bb" font-size="12" font-weight="700">${safe(money(points[0].net))} 净消费</text>`:'';
  return `<svg class="analytics-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="净消费和收入趋势，可悬停数据点查看金额" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="insightsFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#1688fa" stop-opacity=".24"/><stop offset="100%" stop-color="#1688fa" stop-opacity=".012"/></linearGradient></defs>${grid}<line x1="${L}" x2="${W-R}" y1="${zeroY}" y2="${zeroY}" stroke="#adcbe8" stroke-width="1.2"/>${single?singleMarks:`<path d="${area}" fill="url(#insightsFill)"/><path d="${spendPath}" fill="none" stroke="#1676ff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><path d="${incomePath}" fill="none" stroke="#11baa8" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>${circles}`}${labels}</svg>`;
}
function renderCategory(rows){
  categoryRows=rows;
  const byCat=new Map();
  rows.forEach(r=>{
    if(r.txnType!=='expense'&&r.txnType!=='refund')return;
    const name=r.category||'未分类';
    if(!byCat.has(name))byCat.set(name,{name,gross:0,refund:0,value:0,records:[]});
    const item=byCat.get(name);
    if(r.txnType==='expense')item.gross+=r.amountCents;
    else item.refund+=r.amountCents;
    item.value+=net(r);item.records.push(r);
  });
  categoryItems=[...byCat.values()].sort((a,b)=>b.value-a.value||a.name.localeCompare(b.name,'zh-CN'));
  const denominator=categoryItems.reduce((sum,item)=>sum+Math.max(0,item.value),0);
  const gradient=[];let start=0;
  categoryItems.forEach((item,i)=>{
    if(item.value<=0)return;
    const end=start+item.value/Math.max(1,denominator)*100;
    gradient.push(`${colors[i%colors.length]} ${start.toFixed(2)}% ${end.toFixed(2)}%`);start=end;
  });
  get('analyticsDonut').style.background=denominator>0?`conic-gradient(${gradient.join(',')})`:'conic-gradient(#dce7f7 0 100%)';
  get('analyticsCategoryCount').textContent=`${categoryItems.length} 类`;
  const out=get('analyticsCategoryRows');
  if(!categoryItems.length){expandedCategory=null;out.innerHTML='<div class="analytics-empty">这一时期还没有分类消费</div>';return;}
  if(!categoryItems.some(item=>item.name===expandedCategory))expandedCategory=null;
  out.innerHTML=categoryItems.map((item,i)=>{
    const pct=item.value>0?item.value/Math.max(1,denominator)*100:0;
    const opened=expandedCategory===item.name;
    const color=colors[i%colors.length];
    const details=opened?`<div class="analytics-category-details" id="categoryDetail${i}">
      <div class="analytics-category-totals"><span>总支出 <b>${money(item.gross)}</b></span><span>退款 <b>${money(item.refund)}</b></span><span>净消费 <b>${money(item.value)}</b></span></div>
      <div class="analytics-category-txn-count">该期间共 ${item.records.length} 笔支出或退款记录</div>
      <div class="analytics-category-txn-list">${[...item.records].sort((a,b)=>b.txnDate.localeCompare(a.txnDate)||(b.createdAt||'').localeCompare(a.createdAt||'')).map(r=>{
        const refund=r.txnType==='refund';
        return `<div class="analytics-category-txn"><time>${safe(r.txnDate)}</time><div class="analytics-category-txn-copy"><strong>${safe(r.note||r.category||'未填写备注')}</strong><small>${safe(r.payment||'未注明支付方式')} · ${refund?'退款':'支出'}</small></div><b class="${refund?'refund':''}">${refund?'＋':'−'}${money(r.amountCents)}</b></div>`;
      }).join('')}</div>
    </div>`:'';
    return `<div class="analytics-category-item"><button class="analytics-category-toggle" type="button" data-category-index="${i}" aria-expanded="${opened}" ${opened?`aria-controls="categoryDetail${i}"`:''} aria-label="${safe(item.name)}：净消费${safe(money(item.value))}，占比${pct.toFixed(1)}%，${opened?'收起':'展开'}逐笔明细">
      <div class="analytics-category-row"><div class="analytics-category-name"><i style="background:${color}"></i><span title="${safe(item.name)}">${safe(item.name)}</span><div class="analytics-category-values"><b>${money(item.value)}</b><strong>${pct.toFixed(1)}%</strong><em aria-hidden="true">⌄</em></div></div><div class="analytics-progress-track"><span style="width:${pct.toFixed(2)}%;background:${color}"></span></div></div>
    </button>${details}</div>`;
  }).join('');
}
function budgetAnchor(){return period==='custom'?customTo:cursor;}
function budgetMonth(){const anchor=budgetAnchor();return `${anchor.getFullYear()}-${z(anchor.getMonth()+1)}`;}
function renderBudget(rows){
  const month=budgetMonth();
  const v=window.VascontaTax.rollingBudget(latest,month);
  const anchor=budgetAnchor();
  get('analyticsBudgetName').textContent=`${anchor.getFullYear()}年${anchor.getMonth()+1}月预算`;
  if(!v){
    get('analyticsBudgetValue').textContent='尚未启用';
    get('analyticsBudgetFill').style.width='0%';
    get('analyticsBudgetFill').classList.remove('over');
    get('analyticsBudgetFooter').textContent=`模拟税制自 ${window.VascontaTax.startMonth()} 起生效，之前的账目不追溯征税。`;
    renderTaxPanel(null,month);
    return;
  }
  get('analyticsBudgetValue').textContent=money(v.budget);
  const pct=v.budget>0?Math.max(0,v.used/v.budget*100):v.used>0?100:0;
  get('analyticsBudgetFill').style.width=Math.min(100,pct).toFixed(2)+'%';
  get('analyticsBudgetFill').classList.toggle('over',v.remaining<0);
  get('analyticsBudgetFooter').textContent=`真实支出 ${money(v.spend)} + 冻结 ${money(v.freeze)} = 已用 ${money(v.used)}；${v.remaining>=0?'剩余 '+money(v.remaining):'超出 '+money(-v.remaining)}`;
  renderTaxPanel(v,month);
}
function renderTaxPanel(v,month){
  const tax=window.VascontaTax;
  get('vasTaxPeriod').textContent=`${month.slice(0,4)}年${Number(month.slice(5))}月`;
  get('vasTaxActual').textContent=v?money(v.spend):'—';
  get('vasTaxFrozen').textContent=v?money(v.freeze):'—';
  get('vasTaxRemaining').textContent=v?money(v.remaining):'—';
  get('vasTaxRemaining').classList.toggle('vas-negative',!!v&&v.remaining<0);
  get('vasTaxNextBudget').textContent=v?money(v.nextBudget):'—';
  const byCat=tax.monthSummary(latest,month).byCategory;
  get('vasTaxRows').innerHTML=Object.entries(tax.RATES).map(([name,rate])=>
    `<div class="vas-tax-row"><span>${safe(name)}</span><small>${rate}%</small><strong>${money(byCat.get(name)||0)}</strong></div>`
  ).join('');
  get('vasTaxFootnote').textContent=`税制起始月：${tax.startMonth()}。税款在当月冻结，次月自动解冻并入可用余额；旧记录不追溯征税。`;
}

function renderInsights(rows,totals,prev,peak,positiveCats,comparable){
  const lines=[];
  const list=[...positiveCats].filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]);
  if(!rows.length){lines.push('本期尚无记录。新增消费后，趋势和洞察将自动更新。');}
  else{
    if(list.length){const [name,value]=list[0];const positiveTotal=list.reduce((s,[,v])=>s+Math.max(0,v),0);lines.push(`${name}是本期占比最高的消费类别，占正向分类净消费的 ${(value/positiveTotal*100).toFixed(1)}%。`);}
    else lines.push('本期没有正向净消费，可能仅有收入、转账或退款。');
    if(comparable&&prev.net!==0){const pct=Math.abs((totals.net-prev.net)/Math.abs(prev.net)*100).toFixed(1);lines.push(`净消费较上期可比时段${totals.net>=prev.net?'增加':'减少'} ${pct}%，变化金额 ${money(Math.abs(totals.net-prev.net))}。`);}
    else lines.push('上期可比时段无可用于计算百分比的消费数据。');
    if(peak&&peak.value>0)lines.push(`${peak.date} 是本期消费最高的一天，净消费 ${money(peak.value)}。`);
  }
  get('analyticsInsights').innerHTML=lines.map(t=>`<div class="analytics-insight-row"><span class="analytics-tick">✓</span><span>${safe(t)}</span></div>`).join('');
}
function buildPeak(rows){
  const daily=new Map();rows.forEach(r=>daily.set(r.txnDate,(daily.get(r.txnDate)||0)+net(r)));
  return [...daily.entries()].map(([date,value])=>({date,value})).sort((a,b)=>b.value-a.value)[0]||null;
}
function setExcludedChoices(){
  const seen=[...new Set(['驾照专项',...latest.filter(r=>r.txnType==='expense'||r.txnType==='refund').map(r=>r.category)])].filter(Boolean).sort((a,b)=>a.localeCompare(b,'zh-CN'));
  get('analyticsExcludeCategories').innerHTML=seen.map(c=>`<label><input type="checkbox" data-exclude-category="${safe(c)}" ${excluded.includes(c)?'checked':''}><span>${safe(c)}</span></label>`).join('');
}
function render(rows=latest){
  latest=Array.isArray(rows)?rows:[];
  if(!ready)return;
  const r=filteredRecords(latest),b=bounds(cursor),current=dataForRange(r,b),totals=aggregate(current),now=new Date();
  const currentBounds=period==='custom'?null:bounds(now);
  const isCurrent=period!=='custom'&&b.first===currentBounds.first;
  let elapsed=null;
  if(isCurrent)elapsed=countDays(b.from,now);
  const days=isCurrent?Math.min(elapsed,countDays(b.from,b.to)):countDays(b.from,b.to);
  const comparison=samePeriodData(r,b,elapsed);
  const prev=comparison.values;
  const hasComparable=prev.net!==0;
  get('analyticsPeriodLabel').textContent=periodName(b);
  get('analyticsNext').disabled=period==='custom'||b.last>=currentBounds.last;
  get('analyticsPrev').disabled=period==='custom';
  get('analyticsPrev').hidden=period==='custom';
  get('analyticsNext').hidden=period==='custom';
  get('analyticsCustomRange').hidden=period!=='custom';
  get('analyticsRangeSummary').hidden=period!=='custom';
  if(period==='custom'){
    const gross=totals.expenses.reduce((sum,item)=>sum+item.amountCents,0);
    const refunds=totals.refunds.reduce((sum,item)=>sum+item.amountCents,0);
    get('analyticsRangeCaption').textContent=b.first===b.last?'当天总支出':'所选期间总支出';
    get('analyticsRangeGross').textContent=money(gross);
    get('analyticsRangeDays').textContent=`共 ${days} 天 · ${b.first===b.last?'单日':'自定义区间'}`;
    get('analyticsRangeRefund').textContent=`退款 ${money(refunds)}`;
    get('analyticsRangeNet').textContent=`实际净消费 ${money(totals.net)}`;
    get('analyticsRangeCount').textContent=`支出 ${totals.expenses.length} 笔`;
  }
  get('analyticsNetLabel').textContent=period==='custom'?(b.first===b.last?'当天净消费':'区间净消费'):'本期净消费';
  get('analyticsNet').textContent=money(totals.net);
  get('analyticsIncome').textContent=money(totals.income);
  get('analyticsDaily').textContent=money(Math.round(totals.net/Math.max(1,days)));
  get('analyticsDays').textContent=`按 ${days} 个自然日计算`;
  get('analyticsBalance').textContent=money(totals.income-totals.net);
  let comparisonText='上一期可比时段暂无消费';
  let comparisonFigure='—';
  if(hasComparable){
    const difference=totals.net-prev.net, percent=Math.abs(difference/Math.abs(prev.net)*100);
    const direction=difference>0?'增加':difference<0?'减少':'持平';
    comparisonText=difference===0?'与上期可比时段持平':`较上期可比时段${direction} ${percent.toFixed(1)}%`;
    comparisonFigure=difference===0?'0.0%':`${difference>0?'↑':'↓'} ${percent.toFixed(1)}%`;
  }else if(prev.net===0&&totals.net>0) comparisonText='上期消费为零，无法计算变化百分比';
  get('analyticsCompare').textContent=comparisonText;
  get('analyticsChange').textContent=comparisonFigure;
  get('analyticsChange').className='analytics-mini-figure '+(totals.net>prev.net?'up':totals.net<prev.net?'down':'');
  get('analyticsChangeDetails').textContent=`本期 ${money(totals.net)} · 上期可比 ${money(prev.net)}${isCurrent?'（截至今天）':''}`;
  get('analyticsTrendChart').innerHTML=svgLineChart(trendPoints(current,b));
  const customDuration=countDays(b.from,b.to);
  get('analyticsTrendNote').textContent=period==='custom'?(customDuration===1?'单日消费与收入对照：蓝色为净消费、青色为收入。':`已按${customDuration<=31?'天':customDuration<=186?'7 天':customDuration<=730?'30 天':customDuration<=2555?'90 天':'分段'}汇总；共统计 ${customDuration} 天。`):period==='year'?'每个点代表一个月。净消费为支出减退款；收入独立显示。':period==='month'?'每个点代表一天。净消费可能因为退款而小于零。':'周一至周日；图表包含已记录的收入、支出和退款。';
  renderCategory(current);
  renderBudget(r);
  const peak=buildPeak(current);
  get('analyticsPeak').textContent=peak&&peak.value>0?peak.date.slice(5).replace('-','/'):'—';
  get('analyticsPeakDetails').textContent=peak&&peak.value>0?`当日净消费 ${money(peak.value)}`:'本期没有正向净消费';
  const big=totals.expenses.slice().sort((a,b)=>b.amountCents-a.amountCents).slice(0,5);
  get('analyticsTopRecords').innerHTML=big.length?big.map(v=>`<div class="analytics-top-row"><time>${safe(v.txnDate)}</time><div><strong>${safe(v.category)}</strong><span title="${safe(v.note||'')}" >${safe(v.note||v.payment||'消费记录')}</span></div><b>${safe(money(v.amountCents))}</b></div>`).join(''):'<div class="analytics-empty">本期还没有支出明细</div>';
  const cats=new Map();current.forEach(v=>{if(v.txnType==='expense'||v.txnType==='refund')cats.set(v.category,(cats.get(v.category)||0)+net(v));});
  renderInsights(current,totals,prev,peak,[...cats.entries()],hasComparable);
  get('analyticsScopeNote').textContent=mode==='all'?'全部消费：支出减退款；收入单独统计；内部转账不计入收支。':'基础生活：排除选定专项类别的支出与退款；收入和内部转账的口径不变。';
  document.querySelectorAll('[data-analysis-period]').forEach(v=>{const active=v.dataset.analysisPeriod===period;v.classList.toggle('selected',active);v.setAttribute('aria-pressed',String(active));});
  document.querySelectorAll('[data-analysis-mode]').forEach(v=>{const active=v.dataset.analysisMode===mode;v.classList.toggle('selected',active);v.setAttribute('aria-pressed',String(active));});
  setExcludedChoices();
}
function saveCustomRange(){
  try{localStorage.setItem(customKey,JSON.stringify({from:iso(customFrom),to:iso(customTo)}));}catch{}
}
function syncCustomFields(){
  get('analyticsStartDate').value=iso(customFrom);
  get('analyticsEndDate').value=iso(customTo);
  const visibleDate=date=>`${date.getFullYear()}年${date.getMonth()+1}月${date.getDate()}日`;
  get('analyticsStartDateText').textContent=visibleDate(customFrom);
  get('analyticsEndDateText').textContent=visibleDate(customTo);
}
function updateCustomRange(field){
  const input=get(field==='from'?'analyticsStartDate':'analyticsEndDate');
  const value=parseLocalDate(input.value);
  if(!value){get('analyticsDateHint').textContent='请选择有效的日期。';syncCustomFields();return;}
  if(field==='from')customFrom=value;
  else customTo=value;
  const reversed=customFrom>customTo;
  if(reversed){if(field==='from')customTo=new Date(customFrom);else customFrom=new Date(customTo);}
  get('analyticsDateHint').textContent=reversed?'已自动调整另一个日期，确保开始日期不晚于结束日期。':'所选日期均包含在统计中；同一天即为单日查询。';
  syncCustomFields();saveCustomRange();
  period='custom';render();
}
function setup(){
  ready=true;
  get('analyticsCategoryRows').addEventListener('click',event=>{
    const button=event.target.closest('button[data-category-index]');
    if(!button)return;
    const item=categoryItems[Number(button.dataset.categoryIndex)];
    if(!item)return;
    expandedCategory=expandedCategory===item.name?null:item.name;
    renderCategory(categoryRows);
    get('analyticsCategoryRows').querySelector(`button[data-category-index="${button.dataset.categoryIndex}"]`)?.focus({preventScroll:true});
  });
  document.querySelectorAll('[data-analysis-period]').forEach(btn=>btn.addEventListener('click',()=>{period=btn.dataset.analysisPeriod;cursor=new Date();render();}));
  syncCustomFields();
  get('analyticsStartDate').addEventListener('change',()=>updateCustomRange('from'));
  get('analyticsEndDate').addEventListener('change',()=>updateCustomRange('to'));
  get('analyticsToday').addEventListener('click',()=>{
    customFrom=new Date();customTo=new Date();
    get('analyticsDateHint').textContent='已切换到今天，显示当天所有账目。';
    syncCustomFields();saveCustomRange();period='custom';render();
  });
  document.querySelectorAll('[data-analysis-mode]').forEach(btn=>btn.addEventListener('click',()=>{mode=btn.dataset.analysisMode;render();}));
  get('analyticsPrev').addEventListener('click',()=>{cursor=shiftDate(cursor,-1);render();});
  get('analyticsNext').addEventListener('click',()=>{const next=shiftDate(cursor,1);if(bounds(next).first<=bounds(new Date()).first){cursor=next;render();}});
  get('analyticsExcludeCategories').addEventListener('change',event=>{
    const input=event.target.closest('input[data-exclude-category]');if(!input)return;
    const cat=input.dataset.excludeCategory;
    excluded=input.checked?[...new Set([...excluded,cat])]:excluded.filter(c=>c!==cat);
    try{localStorage.setItem(excludedKey,JSON.stringify(excluded));}catch(e){alert('排除类别设置保存失败：'+e.message);}
    render();
  });
  render([...(window.MyLedgerBridge?.getRecords?.()||[]),...(window.VascontaReceivables?.historyRows()||[])]);
}
window.MyLedgerAnalytics={render,onViewChange(view){if(view==='analytics')render([...(window.MyLedgerBridge?.getRecords?.()||[]),...(window.VascontaReceivables?.historyRows()||[])]);}};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',setup);else setup();
})();
