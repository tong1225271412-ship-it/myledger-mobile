/* VASCONTA v0.2.1 · 模拟消费税及滚动预算。独立于实际现金流。 */
(function(root){
  'use strict';
  const RATES = Object.freeze({
    '房租':0,'电费':2,'通讯费':5,'生活物资':10,'餐饮':20,
    '酒水':50,'按摩采耳':50,'交通':5,'数字订阅':0,'财务费用':0,
    '医疗健康':0,'个人护理':10,'学习教育':5,'服饰鞋帽':10,
    '休闲娱乐':20,'电子产品及耐用品':10
  });
  // The agreed policy begins on 2026-12-01, regardless of first install date
  // or a previous V0.2.0 localStorage setting that may have been 2026-11.
  const START_MONTH='2026-12';
  const BASE_BUDGET_CENTS=400000;
  const MONTH_RE=/^\d{4}-(0[1-9]|1[0-2])$/;
  const months=(y,m)=>`${y}-${String(m).padStart(2,'0')}`;
  function startMonth(){return START_MONTH;}
  function amountTax(amountCents,category){
    const rate=RATES[category]??0;
    return Number.isSafeInteger(amountCents)&&amountCents>=0?Math.round(amountCents*rate/100):0;
  }
  function calcTax(txnType,category,amountCents,txnDate){
    if(txnType!=='expense'||String(txnDate||'').slice(0,7)<startMonth())return 0;
    return amountTax(amountCents,category);
  }
  // Old records without taxCents were created before this patch and remain exempt.
  function recordTax(row){
    // Ignore even tax data incorrectly persisted for November by the early V0.2.0 patch.
    // No migration of real spending data is required.
    if(String(row?.txnDate||'').slice(0,7)<START_MONTH)return 0;
    return Number.isSafeInteger(row?.taxCents)?row.taxCents:0;
  }
  function monthSummary(rows,month){
    let spend=0,freeze=0;
    const byCategory=new Map();
    for(const row of rows){
      if(!row?.txnDate?.startsWith(month))continue;
      if(row.txnType==='expense')spend+=row.amountCents;
      if(row.txnType==='refund')spend-=row.amountCents;
      const amount=recordTax(row);
      freeze+=amount;
      if(amount)byCategory.set(row.category,(byCategory.get(row.category)||0)+amount);
    }
    return {spend,freeze,byCategory};
  }
  function nextMonth(ym){const y=Number(ym.slice(0,4)),m=Number(ym.slice(5,7));return months(y+(m===12?1:0),m===12?1:m+1);}
  function rollingBudget(rows,targetMonth){
    if(!MONTH_RE.test(targetMonth||''))return null;
    const start=startMonth();
    if(targetMonth<start)return null;
    const indexed=new Map();
    for(const row of rows){
      const month=String(row?.txnDate||'').slice(0,7);
      if(month<start||month>targetMonth)continue;
      let item=indexed.get(month);
      if(!item){item={spend:0,freeze:0};indexed.set(month,item);}
      if(row.txnType==='expense')item.spend+=row.amountCents;
      else if(row.txnType==='refund')item.spend-=row.amountCents;
      item.freeze+=recordTax(row);
    }
    let budget=BASE_BUDGET_CENTS;
    for(let month=start,step=0;step<2400&&month<=targetMonth;month=nextMonth(month),step++){
      const item=indexed.get(month)||{spend:0,freeze:0};
      const remaining=budget-item.spend-item.freeze;
      const nextBudget=BASE_BUDGET_CENTS+remaining+item.freeze;
      if(month===targetMonth)return {month,start,budget,spend:item.spend,freeze:item.freeze,used:item.spend+item.freeze,remaining,nextBudget};
      budget=nextBudget;
    }
    return null;
  }
  root.VascontaTax=Object.freeze({RATES,BASE_BUDGET_CENTS,startMonth,calcTax,amountTax,recordTax,monthSummary,rollingBudget});
})(typeof window!=='undefined'?window:globalThis);
