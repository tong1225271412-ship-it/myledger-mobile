/* VASCONTA V0.3.8 — optional local interface lock. NOT storage encryption. */
(()=>{
'use strict';
const KEY='vasconta-privacy-v1',ITER=600000,WAIT=30000;
const $=id=>document.getElementById(id),root=document.documentElement,shell=document.querySelector('.app-shell');
const cryptoOK=()=>!!globalThis.crypto?.subtle&&typeof crypto.getRandomValues==='function';
const hex=b=>Array.from(b,n=>n.toString(16).padStart(2,'0')).join('');
const unhex=s=>Uint8Array.from(s.match(/../g),x=>parseInt(x,16));
const rand=n=>hex(crypto.getRandomValues(new Uint8Array(n)));
const enc=s=>new TextEncoder().encode(s);
const pinOK=s=>/^\d{6}$/.test(s);
const codeNorm=s=>s.trim().replace(/[\s-]/g,'').toLowerCase();
const hashOK=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const saltOK=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
const same=(a,b)=>{if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;};
async function pinHash(pin,salt){const key=await crypto.subtle.importKey('raw',enc(pin),'PBKDF2',false,['deriveBits']);return hex(new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:unhex(salt),iterations:ITER},key,256)));}
async function recoveryHash(code,salt){return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',enc('VASCONTA-RECOVERY-v1:'+salt+':'+code))));}
function valid(c){return c&&c.version===1&&c.iterations===ITER&&saltOK(c.salt)&&hashOK(c.pinHash)&&saltOK(c.recoverySalt)&&hashOK(c.recoveryHash)&&Number.isInteger(c.failures)&&c.failures>=0&&c.failures<=5&&Number.isFinite(c.until)&&c.until>=0;}
let state=null,raw=null,fault='',locked=false,shield=false,backgroundAt=null,mode='',draft=null,busy=false,epoch=0;
const face=globalThis.VascontaFace;
let faceSupported=false,faceAuthorized=false,faceDraft=null,native=null;
const faceSaved=()=>!!(state?.face&&face?.valid(state.face));
function read(){try{raw=localStorage.getItem(KEY);state=raw===null?null:JSON.parse(raw);if(state!==null&&!valid(state)||raw!==null&&state===null)throw Error('应用锁配置异常，未自动清除。');fault='';}catch(e){state=null;fault='应用锁配置无法读取，请勿清除网站数据。';}}
function persist(next){
 if(localStorage.getItem(KEY)!==raw)throw Error('安全设置已在另一页面变化，请重新打开 APP。');
 if(next===null){localStorage.removeItem(KEY);raw=null;}else{if(!valid(next))throw Error('应用锁配置无效。');const s=JSON.stringify(next);localStorage.setItem(KEY,s);raw=s;}
 state=next;
}
function msg(id,text){$(id).textContent=text;$(id).hidden=!text;}
function clearInputs(ids){for(const id of ids)$(id).value='';}
function clearSettings(){draft=null;mode='';faceAuthorized=false;faceDraft=null;$('vcFaceReady').hidden=true;$('vcFaceRegister').hidden=false;$('vcFaceRegister').disabled=false;$('vcFaceTest').hidden=true;msg('vcFaceError','');$('vcSettingsForm').hidden=true;$('vcRecoverySetup').hidden=true;$('vcRecoveryCode').textContent='';$('vcRecoverySaved').checked=false;$('vcEnable').disabled=true;clearInputs(['vcOld','vcNew','vcRepeat']);msg('vcSettingsError','');msg('vcEnableError','');}
function clearGate(){clearInputs(['vcUnlockPin','vcResetCode','vcResetPin','vcResetRepeat']);$('vcResetForm').hidden=true;msg('vcGateError','');}
function cancelPending(){epoch++;if(native){native.abort();native=null;}busy=false;clearSettings();clearGate();}
function paintSettings(){
 $('vcStatus').textContent=fault?'配置异常':state?'已启用 · 本设备':'尚未设置密码';
 $('vcBadge').textContent=state?'已开启':'未开启';$('vcBadge').classList.toggle('is-on',!!state);
 $('vcOffActions').hidden=!!state||!!fault;$('vcOnActions').hidden=!state;
 $('vcStartSetup').disabled=!cryptoOK();
 $('vcFaceState').textContent=faceSaved()?'已开启':state?.face?'凭据不可用':'未开启';
 $('vcFaceSetup').hidden=faceSaved();$('vcFaceSetup').disabled=!faceSupported;
 $('vcFaceDisable').hidden=!state?.face;
 $('vcFaceHint').textContent=faceSupported?'由系统验证，可能使用 Face ID 或设备密码；应用密码始终保留。':'当前环境尚未确认支持系统验证；仍可使用原应用密码。';
 $('vcSettingHint').textContent=!cryptoOK()?'当前环境不支持安全密码验证。未启用时不影响记账。':state?'应用锁已启用；恢复码请妥善保管。':'密码由你主动设置；升级后默认不锁定。';
}
function renderGate(){
 const protectedNow=locked||shield||!!fault;
 root.classList.toggle('vc-protected',protectedNow);$('vcPrivacyGate').hidden=!protectedNow;
 shell.inert=protectedNow;if(protectedNow)shell.setAttribute('aria-hidden','true');else shell.removeAttribute('aria-hidden');
 if(protectedNow){const splash=$('vascontaSplash');if(splash)splash.remove();}
 $('vcGateBody').hidden=shield&&!locked&&!fault;
 $('vcGateTitle').textContent=fault?'无法读取应用锁':$('vcResetForm').hidden?'请输入应用密码':'使用恢复码重设密码';
 $('vcGateText').textContent=fault||(!cryptoOK()?'安全验证不可用，请通过原 HTTPS 地址打开。':'个人财务隐私保护');
 $('vcUnlockForm').hidden=!locked||!!fault||!$('vcResetForm').hidden;
 $('vcForgot').disabled=busy||!cryptoOK();
 $('vcFaceUnlock').hidden=!locked||!!fault||!$('vcResetForm').hidden||!faceSaved()||!faceSupported;
 tick();
}
function remaining(){return state?Math.max(0,Math.ceil((state.until-Date.now())/1000)):0;}
function tick(){const sec=remaining();$('vcUnlockBtn').disabled=busy||!cryptoOK()||sec>0;$('vcFaceUnlock').disabled=busy||!faceSupported||sec>0;$('vcFaceRegister').disabled=busy;$('vcFaceTest').disabled=busy;$('vcResetBtn').disabled=busy||!cryptoOK()||sec>0;
 $('vcUnlockBtn').textContent=sec>0?'请等待 '+sec+' 秒':busy?'正在验证…':'解锁';
 $('vcResetBtn').textContent=sec>0?'请等待 '+sec+' 秒':busy?'正在验证…':'重设密码并解锁';
 $('vcSettingsSubmit').disabled=busy;$('vcSettingsSubmit').textContent=busy?'正在处理…':mode==='setup'?'下一步':mode==='change'?'保存新密码':mode==='face'?'验证密码':mode==='faceDisable'?'确认关闭':'确认关闭';
}
function lock(){if(!state&&!fault)return;cancelPending();locked=true;shield=false;renderGate();}
function unlock(){locked=false;shield=false;backgroundAt=null;clearGate();renderGate();paintSettings();}
function begin(m){if(locked||shield||fault||busy)return;clearSettings();mode=m;msg('vcNotice','');$('vcSettingsForm').hidden=false;$('vcSettingsFormTitle').textContent=m==='setup'?'设置六位数字密码':m==='change'?'修改应用密码':m==='face'?'开启 Face ID · 验证应用密码':m==='faceDisable'?'关闭 Face ID · 验证应用密码':'关闭应用锁';$('vcOldWrap').hidden=m==='setup';$('vcNewWrap').hidden=!['setup','change'].includes(m);tick();}
function newPin(a,b){if(!pinOK(a))throw Error('请输入六位数字密码。');if(a!==b)throw Error('两次密码不一致，请重新输入。');}
function ensureCurrent(token){if(token!==epoch||document.hidden||localStorage.getItem(KEY)!==raw)throw Error('操作已中断，请重新尝试。');}
function failed(){const n=(state.until&&state.until<=Date.now()?0:state.failures)+1;persist({...state,failures:Math.min(n,5),until:n>=5?Date.now()+WAIT:0});}
async function checkPin(pin,token){if(remaining())throw Error('尝试次数过多，请稍后重试。');if(!pinOK(pin))throw Error('请输入六位数字密码。');const h=await pinHash(pin,state.salt);ensureCurrent(token);if(!same(h,state.pinHash)){failed();throw Error(remaining()?'已连续输错5次，请等待30秒。':'密码错误，请重试。');}}
function beginBusy(){if(busy)return null;busy=true;tick();return epoch;}
function finishBusy(token){if(token===epoch){busy=false;tick();}}
$('vcStartSetup').onclick=()=>begin('setup');$('vcStartChange').onclick=()=>begin('change');$('vcStartDisable').onclick=()=>begin('disable');
$('vcCancelSettings').onclick=()=>{cancelPending();tick();};$('vcCancelRecovery').onclick=()=>{cancelPending();tick();};
$('vcLockNow').onclick=lock;
$('vcFaceSetup').onclick=()=>{if(state&&faceSupported)begin('face');};
$('vcFaceDisable').onclick=()=>{if(state?.face)begin('faceDisable');};
$('vcFaceCancel').onclick=()=>{cancelPending();tick();};
$('vcSettingsForm').addEventListener('submit',async e=>{
 e.preventDefault();if(locked||shield||fault||!mode||!cryptoOK())return;
 const token=beginBusy();if(token===null)return;msg('vcSettingsError','');
 try{
  const m=mode,p=$('vcNew').value,r=$('vcRepeat').value,old=$('vcOld').value;
  if(m==='setup'||m==='change')newPin(p,r);
  if(m!=='setup'){if(!state)throw Error('应用锁尚未启用。');await checkPin(old,token);}
  if(m==='face'){ensureCurrent(token);faceAuthorized=true;$('vcSettingsForm').hidden=true;clearInputs(['vcOld','vcNew','vcRepeat']);$('vcFaceReady').hidden=false;return;}
  if(m==='faceDisable'){ensureCurrent(token);const next={...state,failures:0,until:0};delete next.face;persist(next);clearSettings();paintSettings();msg('vcNotice','Face ID 已关闭，原密码仍有效。');return;}
  if(m==='disable'){ensureCurrent(token);persist(null);clearSettings();paintSettings();msg('vcNotice','应用锁已关闭，账本数据未改动。');return;}
  const salt=rand(16),h=await pinHash(p,salt);ensureCurrent(token);
  if(m==='change'){persist({...state,salt,pinHash:h,failures:0,until:0});clearSettings();paintSettings();msg('vcNotice','密码已修改，下次解锁使用新密码。');return;}
  if(state)throw Error('应用锁已设置。');
  const code=rand(16),rs=rand(16),rh=await recoveryHash(code,rs);ensureCurrent(token);
  draft={version:1,iterations:ITER,salt,pinHash:h,recoverySalt:rs,recoveryHash:rh,failures:0,until:0};
  $('vcSettingsForm').hidden=true;clearInputs(['vcOld','vcNew','vcRepeat']);$('vcRecoveryCode').textContent=code.toUpperCase().match(/.{4}/g).join('-');$('vcRecoverySetup').hidden=false;
 }catch(e){if(token===epoch)msg('vcSettingsError',e.message);}finally{finishBusy(token);}
});
$('vcRecoverySaved').onchange=()=>{$('vcEnable').disabled=!$('vcRecoverySaved').checked||!draft;};
$('vcEnable').onclick=()=>{
 if(!draft||!$('vcRecoverySaved').checked||state||fault||document.hidden)return;
 try{persist(draft);clearSettings();locked=false;shield=false;paintSettings();renderGate();msg('vcNotice','应用锁已启用。本次可继续使用，下次打开 APP 时需验证密码。');}
 catch(e){msg('vcEnableError',e.message);}
};
$('vcUnlockForm').addEventListener('submit',async e=>{
 e.preventDefault();if(!locked||!state||fault||!cryptoOK())return;const token=beginBusy();if(token===null)return;msg('vcGateError','');
 try{await checkPin($('vcUnlockPin').value,token);ensureCurrent(token);if(state.failures||state.until)persist({...state,failures:0,until:0});unlock();}
 catch(e){if(token===epoch){$('vcUnlockPin').value='';msg('vcGateError',e.message);}}finally{finishBusy(token);}
});
$('vcForgot').onclick=()=>{if(busy||!state||fault)return;clearGate();$('vcResetForm').hidden=false;renderGate();};
$('vcBackUnlock').onclick=()=>{if(busy)return;clearGate();renderGate();};
$('vcResetForm').addEventListener('submit',async e=>{
 e.preventDefault();if(!locked||!state||fault||!cryptoOK())return;const token=beginBusy();if(token===null)return;msg('vcGateError','');
 try{
  if(remaining())throw Error('尝试次数过多，请稍后重试。');
  const code=codeNorm($('vcResetCode').value),p=$('vcResetPin').value;
  if(!saltOK(code))throw Error('恢复码格式不正确。');newPin(p,$('vcResetRepeat').value);
  const h=await recoveryHash(code,state.recoverySalt);ensureCurrent(token);
  if(!same(h,state.recoveryHash)){failed();throw Error(remaining()?'已连续输错5次，请等待30秒。':'恢复码不正确。');}
  const salt=rand(16),ph=await pinHash(p,salt);ensureCurrent(token);
  const next={...state,salt,pinHash:ph,failures:0,until:0};delete next.face;persist(next);unlock();msg('vcNotice','密码已重设，原恢复码仍有效。若需要，请重新开启 Face ID。');
 }catch(e){if(token===epoch){clearInputs(['vcResetCode','vcResetPin','vcResetRepeat']);msg('vcGateError',e.message);}}finally{finishBusy(token);}
});
function nativeStart(){const token=beginBusy();if(token===null)return null;native=new AbortController();return {token,signal:native.signal};}
function nativeFinish(op){if(op.token===epoch){native=null;finishBusy(op.token);}}
function faceErr(e){return e?.name==='NotAllowedError'||e?.name==='AbortError'?'系统验证已取消或未完成，可以继续使用应用密码。':e?.message||'系统验证失败，请使用应用密码。';}
$('vcFaceRegister').onclick=async()=>{
 if(!faceAuthorized||!state||!faceSupported||locked||shield||document.hidden)return;
 const op=nativeStart();if(!op)return;msg('vcFaceError','');
 try{const rec=await face.enroll(op.signal);ensureCurrent(op.token);faceDraft=rec;$('vcFaceRegister').hidden=true;$('vcFaceTest').hidden=false;}
 catch(e){if(op.token===epoch)msg('vcFaceError',faceErr(e));}finally{nativeFinish(op);}
};
$('vcFaceTest').onclick=async()=>{
 if(!faceAuthorized||!faceDraft||!state||locked||shield||document.hidden)return;
 const op=nativeStart();if(!op)return;msg('vcFaceError','');
 try{if(!await face.verify(faceDraft,op.signal))throw Error('系统验证失败。');ensureCurrent(op.token);persist({...state,face:faceDraft,failures:0,until:0});clearSettings();paintSettings();msg('vcNotice','Face ID / 系统验证已启用，应用密码仍有效。');}
 catch(e){if(op.token===epoch)msg('vcFaceError',faceErr(e));}finally{nativeFinish(op);}
};
$('vcFaceUnlock').onclick=async()=>{
 if(!locked||!faceSaved()||!faceSupported||remaining()||document.hidden)return;
 const op=nativeStart();if(!op)return;msg('vcGateError','');
 try{if(!await face.verify(state.face,op.signal))throw Error('系统验证失败。');ensureCurrent(op.token);if(state.failures||state.until)persist({...state,failures:0,until:0});unlock();}
 catch(e){if(op.token===epoch)msg('vcGateError',faceErr(e));}finally{nativeFinish(op);}
};
function hide(){if(!state&&!fault)return;
 if(native){if(backgroundAt===null)backgroundAt=Date.now();shield=true;renderGate();return;}
 epoch++;busy=false;clearSettings();clearGate();if(backgroundAt===null)backgroundAt=Date.now();shield=true;renderGate();}
function show(){if(!state&&!fault)return;if(document.hidden)return;const elapsed=backgroundAt===null?0:Date.now()-backgroundAt;backgroundAt=null;if(native&&elapsed>=0&&elapsed<WAIT&&!fault){shield=false;renderGate();return;}if(locked||fault||elapsed>=WAIT||elapsed<0){lock();return;}shield=false;renderGate();}
document.addEventListener('visibilitychange',()=>document.hidden?hide():show());
window.addEventListener('pagehide',()=>{if(state||fault){lock();backgroundAt=Date.now();}});
window.addEventListener('pageshow',e=>{if(e.persisted&&(state||fault))lock();else show();});
window.addEventListener('storage',e=>{if(e.key!==KEY&&e.key!==null)return;cancelPending();read();locked=!!state||!!fault;shield=false;paintSettings();renderGate();});
read();locked=!!state||!!fault;shield=!!state&&document.hidden;clearSettings();clearGate();paintSettings();renderGate();setInterval(tick,1000);if(face?.available())face.platform().then(ok=>{faceSupported=!!ok;paintSettings();renderGate();}).catch(()=>{});
})();
