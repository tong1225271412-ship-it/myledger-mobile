/* VASCONTA V0.3.8 — WebAuthn platform verification; local UI lock only. */
(()=>{
 'use strict';
 const W=globalThis;
 const bytes=x=>new Uint8Array(x);
 const b64=x=>{let s='';for(const b of bytes(x))s+=String.fromCharCode(b);return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');};
 const dec=s=>{if(typeof s!=='string'||!/^[\w-]+$/.test(s))throw Error('凭据格式无效。');return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));};
 const random=n=>crypto.getRandomValues(new Uint8Array(n));
 const hash=x=>crypto.subtle.digest('SHA-256',x);
 const enc=s=>new TextEncoder().encode(s);
 const same=(a,b)=>{a=bytes(a);b=bytes(b);if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a[i]^b[i];return d===0;};
 const join=(a,b)=>{a=bytes(a);b=bytes(b);const o=new Uint8Array(a.length+b.length);o.set(a);o.set(b,a.length);return o;};
 const rp=()=>location.hostname;
 const available=()=>!!(W.isSecureContext&&W.crypto?.subtle&&W.PublicKeyCredential&&navigator.credentials?.create&&navigator.credentials?.get&&rp());
 async function platform(){try{return available()&&await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();}catch{return false;}}
 function valid(c){return !!c&&c.v===1&&c.alg===-7&&c.origin===location.origin&&c.rp===rp()&&typeof c.id==='string'&&c.id.length<=1400&&/^[\w-]+$/.test(c.id)&&typeof c.pub==='string'&&c.pub.length<500&&/^[\w-]+$/.test(c.pub)&&typeof c.user==='string'&&/^[\w-]+$/.test(c.user)&&c.user.length<100;}
 function client(raw,challenge,type){const data=JSON.parse(new TextDecoder().decode(raw));if(data.type!==type||data.challenge!==b64(challenge)||data.origin!==location.origin||data.crossOrigin===true)throw Error('身份验证请求不匹配。');}
 async function authData(raw,registration){const a=bytes(raw);if(a.length<37||!same(a.slice(0,32),await hash(enc(rp())))||(a[32]&5)!==5)throw Error('未完成设备身份验证。');if(registration&&!(a[32]&64))throw Error('设备未返回有效的注册凭据。');return a;}
 // WebAuthn ECDSA signatures use ASN.1 DER; WebCrypto expects fixed-width r||s.
 function signature(raw){const a=bytes(raw);let i=0;function len(){if(i>=a.length)throw Error('签名格式错误。');const n=a[i++];if(n<128)return n;if(n!==129||i>=a.length)throw Error('签名格式错误。');return a[i++];}
  if(a[i++]!==48||len()!==a.length-i)throw Error('签名格式错误。');const out=new Uint8Array(64);
  for(let j=0;j<2;j++){if(a[i++]!==2)throw Error('签名格式错误。');let n=len();if(n<1||n>33||i+n>a.length||a[i]&128)throw Error('签名格式错误。');if(n>1&&a[i]===0){if(!(a[i+1]&128))throw Error('签名格式错误。');i++;n--;}if(n>32)throw Error('签名格式错误。');out.set(a.slice(i,i+n),j*32+32-n);i+=n;}
  if(i!==a.length)throw Error('签名格式错误。');return out;
 }
 async function enroll(signal){
  if(!available())throw Error('此设备暂不支持系统身份验证。');
  const challenge=random(32),user=random(32);
  const c=await navigator.credentials.create({signal,publicKey:{challenge,rp:{name:'VASCONTA',id:rp()},user:{id:user,name:'vasconta-local',displayName:'VASCONTA 应用锁'},pubKeyCredParams:[{type:'public-key',alg:-7}],authenticatorSelection:{authenticatorAttachment:'platform',residentKey:'required',userVerification:'required'},attestation:'none',timeout:60000}});
  if(!c||c.type!=='public-key'||c.authenticatorAttachment==='cross-platform')throw Error('未取得本机系统凭据。');
  const r=c.response;client(r.clientDataJSON,challenge,'webauthn.create');
  if(typeof r.getPublicKey!=='function'||typeof r.getAuthenticatorData!=='function'||r.getPublicKeyAlgorithm?.()!==-7)throw Error('当前系统无法读取注册凭据，请继续使用应用密码。');
  const a=await authData(r.getAuthenticatorData(),true),id=bytes(c.rawId),size=(a[53]<<8)|a[54];
  if(a.length<55+size||!size||!same(a.slice(55,55+size),id))throw Error('注册凭据编号不匹配。');
  const pub=r.getPublicKey();if(!pub)throw Error('未收到系统公钥。');
  await crypto.subtle.importKey('spki',pub,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  const record={v:1,alg:-7,origin:location.origin,rp:rp(),id:b64(id),pub:b64(pub),user:b64(user)};
  if(!valid(record))throw Error('凭据格式无效。');return record;
 }
 async function verify(record,signal){
  if(!available()||!valid(record))throw Error('当前系统无法使用此验证凭据，请使用应用密码。');
  const challenge=random(32);
  const c=await navigator.credentials.get({signal,publicKey:{challenge,rpId:rp(),allowCredentials:[{id:dec(record.id),type:'public-key',transports:['internal']}],userVerification:'required',timeout:60000}});
  if(!c||c.type!=='public-key'||c.authenticatorAttachment==='cross-platform'||!same(c.rawId,dec(record.id)))throw Error('系统凭据不匹配。');
  const r=c.response;client(r.clientDataJSON,challenge,'webauthn.get');
  if(r.userHandle&&!same(r.userHandle,dec(record.user)))throw Error('身份验证用户不匹配。');
  const a=await authData(r.authenticatorData,false),k=await crypto.subtle.importKey('spki',dec(record.pub),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},k,signature(r.signature),join(a,await hash(r.clientDataJSON))))throw Error('系统身份验证签名无效。');
  return true;
 }
 W.VascontaFace={available,platform,valid,enroll,verify};
})();
