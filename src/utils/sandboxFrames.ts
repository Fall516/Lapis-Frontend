export const TOWN_EMBED_URL = 'about:blank';

/**
 * 酒馆「切开局」兼容垫片：注入到内层文档的角色 api 脚本中，先于卡脚本执行。
 * 作用域契约：注入侧必须已声明 frame（帧 id）、stChat（chat[0] 快照）、stSwipeBase（当前 swipe_id）。
 * 卡脚本读写 SillyTavern.chat[0].swipe_id/mes 后调 saveChat：swipe_id 与注入基线不一致，
 * 就向父页发 tavern-switch-greeting（父页白名单校验后才切真实开场白）；
 * reloadCurrentChat 由父页重渲染达成，沙箱内不重载。垫片本身不开放 App 存储读写，
 * 也没有任何网络能力——外层沙箱令牌与两层 CSP 原样不变。
 */
export const SILLYTAVERN_SWIPE_SHIM_SOURCE = `if(!window.SillyTavern||typeof window.SillyTavern!=='object')window.SillyTavern={};
if(!Array.isArray(window.SillyTavern.chat))window.SillyTavern.chat=[stChat||{swipes:[''],swipe_id:0,mes:'',is_user:false,name:''}];
if(typeof window.SillyTavern.saveChat!=='function')window.SillyTavern.saveChat=function(){var c=window.SillyTavern.chat&&window.SillyTavern.chat[0];var i=c&&typeof c.swipe_id==='number'?Math.floor(c.swipe_id):-1;if(c&&i!==stSwipeBase&&Array.isArray(c.swipes)&&i>=0&&i<c.swipes.length)parent.postMessage({tavoFrame:frame,type:'tavern-switch-greeting',index:i},'*');return Promise.resolve()};
if(typeof window.SillyTavern.reloadCurrentChat!=='function')window.SillyTavern.reloadCurrentChat=function(){return Promise.resolve()};
if(typeof window.SillyTavern.getContext!=='function')window.SillyTavern.getContext=function(){return window.SillyTavern};`;

/**
 * 酒馆助手（TavernHelper/JS-Slash-Runner）通用兼容面——注入在同一 api 脚本内，
 * 可闭包访问该脚本已声明的 frame/api(vars 桥)/stChat/stSwipeBase。
 * 只做能安全映射到Fall既有能力的函数；其余给无害空实现+console.warn，
 * 保证卡脚本不因 ReferenceError 整段停摆。沙箱令牌与两层 CSP 原样不变。
 */
export const TAVERN_API_SHIM_SOURCE = `
// ── SillyTavern 上下文补全：角色表/当前角色/getContext 扩展 ──
if(!Array.isArray(window.SillyTavern.characters))window.SillyTavern.characters=[{name:(stChat&&stChat.name)||'',avatar:''}];
if(window.SillyTavern.characterId===undefined)window.SillyTavern.characterId=0;
if(!window.SillyTavern.chatMetadata)window.SillyTavern.chatMetadata={};
// ── 帧内事件总线：eventOn/eventOnce/eventEmit + tavern_events 常量 ──
var __tavEvts={};
function tavOn(e,f){if(typeof f!=='function')return f;(__tavEvts[e]=__tavEvts[e]||[]).push({f:f,once:false});return f}
function tavOnce(e,f){if(typeof f!=='function')return f;(__tavEvts[e]=__tavEvts[e]||[]).push({f:f,once:true});return f}
function tavEmit(e){var a=Array.prototype.slice.call(arguments,1);var list=(__tavEvts[e]||[]).slice();var keep=[];list.forEach(function(h){try{h.f.apply(null,a)}catch(err){console.warn('[tavo] event handler error',err)}if(!h.once)keep.push(h)});__tavEvts[e]=keep}
window.tavern_events={MESSAGE_RECEIVED:'message_received',MESSAGE_SENT:'message_sent',CHAT_CHANGED:'chat_changed',GENERATION_ENDED:'generation_ended',GENERATION_STARTED:'generation_started'};
// ── 宏替换：{{getvar::x}}/{{var::x}}/{{user}}/{{char}} ──
function tavMacros(str){var s=String(str==null?'':str);
 function gv(path){var key=sk('chat:'+String(path||'').trim());if(Object.prototype.hasOwnProperty.call(vars,key)){var v=vars[key];return v==null?'':(typeof v==='object'?JSON.stringify(v):String(v))}return ''}
 return s.replace(/\\{\\{(?:getvar|var)::([^}]+)\\}\\}/gi,function(_,p){var v=gv(String(p).trim());return v==null?'':(typeof v==='object'?JSON.stringify(v):String(v))})
  .replace(/\\{\\{user\\}\\}/gi,(stChat&&stChat.user_name)||'').replace(/\\{\\{char\\}\\}/gi,(stChat&&stChat.name)||'')}
// ── 变量读写：getVariables/replaceVariables/insertOrAssignVariables ──
function tavGetVars(type){var out={},pre=(type==='character'||type==='char'?'char':(type==='global'?'global':'chat'))+':';for(var k in vars){if(k.indexOf(pre)===0)out[k.slice(pre.length)]=vars[k]}return out}
function tavSetVars(obj,type){if(!obj||typeof obj!=='object')return Promise.resolve();var scope=(type==='character'||type==='char')?'char':(type==='global'?'global':'chat');Object.keys(obj).forEach(function(k){api.set(k,obj[k],scope)});return Promise.resolve()}
// ── /send 频率闸：同一帧(=同一条消息)10s 冷却+累计≤3次；手势要求见 tavSlash ──
var tavSendCount=0,tavLastSendAt=0;
// ── 酒馆助手主对象 ──
var TH={
 chat_id:0,
 getContext:function(){return window.SillyTavern.getContext()},
 // setChatMessages({message_id,swipe_id})：唯一可安全映射=切 swipe/开场白（与 saveChat 同一 postMessage 路）
 setChatMessages:function(msgs,opts){try{var m0=Array.isArray(msgs)&&msgs[0];var sid=m0&&typeof m0.swipe_id==='number'?Math.floor(m0.swipe_id):-1;if(sid>=0&&sid!==stSwipeBase&&stChat&&Array.isArray(stChat.swipes)&&sid<stChat.swipes.length)parent.postMessage({tavoFrame:frame,type:'tavern-switch-greeting',index:sid},'*')}catch(e){console.warn('[tavo] TavernHelper.setChatMessages',e)}return Promise.resolve()},
 getChatMessages:function(range){return Promise.resolve([Object.assign({},stChat||{})])},
 createChatMessages:function(){console.warn('[tavo] TavernHelper.createChatMessages 无安全映射，空实现');return Promise.resolve()},
 deleteChatMessages:function(){console.warn('[tavo] TavernHelper.deleteChatMessages 无安全映射，空实现');return Promise.resolve()},
 getVariables:function(opt){return tavGetVars(opt&&opt.type)},
 replaceVariables:function(obj,opt){return tavSetVars(obj,opt&&opt.type)},
 insertOrAssignVariables:function(obj,opt){if(!obj||typeof obj!=='object')return Promise.resolve();var scope=(opt&&opt.type==='character')?'char':'chat';Object.keys(obj).forEach(function(k){api.update(k,obj[k],scope)});return Promise.resolve()},
 deleteVariable:function(name,opt){api.unset(name,(opt&&opt.type==='character')?'char':'chat');return Promise.resolve()},
 getCharData:function(){return{name:(stChat&&stChat.name)||'',description:'',avatar:''}},
 getCharAvatarPath:function(){return''},
 getLastMessageId:function(){return 0},
 substitudeMacros:tavMacros,
 triggerSlash:function(cmd){return Promise.resolve(tavSlash(cmd))},
 eventOn:tavOn,eventOnce:tavOnce,eventEmit:function(e){return Promise.resolve(tavEmit.apply(null,arguments))},
 on:function(e,f){return tavOn(e,f)},once:function(e,f){return tavOnce(e,f)},off:function(){},
 get toastr(){return window.toastr},
};
function tavSlash(raw){var s=String(raw||'').trim();var m=/^\\/(\\w+)\\s*([\\s\\S]*)$/.exec(s);if(!m)return'';var cmd=m[1].toLowerCase(),arg=(m[2]||'').trim();
 if(cmd==='swipe'){var n=parseInt(arg,10);if(!isNaN(n)&&stChat&&Array.isArray(stChat.swipes)){var idx=n<=0?stChat.swipes.length+n:n-1;if(idx>=0&&idx<stChat.swipes.length)parent.postMessage({tavoFrame:frame,type:'tavern-switch-greeting',index:idx},'*')}return''}
 if(cmd==='echo'){if(window.toastr&&window.toastr.info)window.toastr.info(arg);return arg}
 if(cmd==='setvar'||cmd==='getvar'||cmd==='addvar'||cmd==='incvar'||cmd==='decvar'){var sp=arg.split(/\\s+/);var key=sp[0]||'';if(cmd==='getvar'){var v=api.get(key,undefined,'chat');return v===undefined?'':v}
  if(cmd==='setvar')return api.set(key,sp.slice(1).join(' '),'chat');
  if(cmd==='addvar'||cmd==='incvar'||cmd==='decvar'){var cur=Number(api.get(key,0,'chat'))||0;var d=cmd==='incvar'?1:cmd==='decvar'?-1:Number(sp.slice(1).join(' '))||0;return api.set(key,cur+d,'chat')}}
 if(cmd==='send'||cmd==='sendas'||cmd==='sys'){
  // 写操作只在 roleBridge 帧生效（api 脚本随帧注入，非游戏助手帧此旗为 false）。
  if(!roleBridge){console.warn('[tavo] /send 仅游戏助手/游戏卡帧可用');return''}
  if(!arg)return'';
  // 手势/频率闸：近 5s 真实用户手势 + 同帧 10s 冷却 + 本条消息累计≤3 次。
  var __t=Date.now();
  if(!lastGestureAt||__t-lastGestureAt>5000){console.warn('[tavo] /send 需要近5秒内的用户手势');return''}
  if(__t-tavLastSendAt<10000){console.warn('[tavo] /send 冷却中(10s)');return''}
  if(tavSendCount>=3){console.warn('[tavo] /send 本条消息已达上限(3次)');return''}
  tavSendCount++;tavLastSendAt=__t;
  parent.postMessage({tavoFrame:frame,type:'tavern-send-user',text:arg,name:(stChat&&stChat.user_name)||''},'*');return''}
 if(cmd==='trigger'||cmd==='gen'||cmd==='popup'||cmd==='buttons'){console.warn('[tavo] /'+cmd+' 无安全映射，空实现');return''}
 console.warn('[tavo] 未实现的斜杠命令 /'+cmd);return''}
window.TavernHelper=window.TavernHelper||TH;
// iframe_client 风格命名（部分卡用这一族名字）
window.getVariables=tavGetVars;window.replaceVariables=function(o,o2){return tavSetVars(o,o2&&o2.type)};window.insertOrAssignVariables=function(o){return TH.insertOrAssignVariables(o)};
window.getChatMessages=function(r){return TH.getChatMessages(r)};window.setChatMessages=function(m,o){return TH.setChatMessages(m,o)};
window.createChatMessages=function(){console.warn('[tavo] createChatMessages 空实现');return Promise.resolve()};window.deleteChatMessages=function(){return Promise.resolve()};
window.eventOn=tavOn;window.eventOnce=tavOnce;window.eventEmit=function(e){tavEmit.apply(null,arguments)};
window.getLastMessageId=function(){return 0};window.substitudeMacros=tavMacros;window.triggerSlash=function(c){return Promise.resolve(tavSlash(c))};
window.getCharData=function(){return TH.getCharData()};window.getCharAvatarPath=function(){return''};
// lodash 迷你面：卡脚本只引用常用集合函数；无网络、纯本地。
if(typeof window._==='undefined'){window._={map:function(a,f){return(a||[]).map(f)},filter:function(a,f){return(a||[]).filter(f)},forEach:function(a,f){(a||[]).forEach(f)},each:function(a,f){(a||[]).forEach(f)},find:function(a,f){return(a||[]).find(f)},isArray:Array.isArray,isObject:function(v){return v!==null&&typeof v==='object'},keys:function(o){return Object.keys(o||{})},get:function(o,p,d){var c=o,i,parts=String(p).split('.');for(i=0;i<parts.length;i++){if(c==null)return d;c=c[parts[i]]}return c===undefined?d:c},cloneDeep:function(v){try{return JSON.parse(JSON.stringify(v))}catch(e){return v}}};}`;

const CHILD_FRAME_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data: blob:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'";

/** 一〇二七批·卡联网开关：host 规范化与过滤。只接受 https 字面主机，拒绝 localhost/IP/自家域名。
 *  返回 null 表示该主机不应进白名单。 */
export function normalizeNetworkHost(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let host = raw.trim();
  if (!host) return null;
  // 去掉协议前缀（只用于判断 https/http）
  const schemeMatch = /^([a-z][a-z0-9+.-]*):\/\//i.exec(host);
  if (schemeMatch) {
    if (schemeMatch[1].toLowerCase() !== 'https') return null; // 只放 https
    host = host.slice(schemeMatch[0].length);
  }
  // 去掉 path/query/fragment
  host = host.split(/[/?#]/)[0];
  // IPv6 字面量：[::1] 形式
  if (host.startsWith('[')) return null;
  host = host.toLowerCase();
  // 端口保留（:8443），但校验整体格式
  if (!/^[a-z0-9.-]+(:\d+)?$/.test(host)) return null;
  if (host.length > 253) return null;
  // 拒绝标签过多（防 a.b.c.d... 超长点分）
  if (host.split('.').length > 16) return null;
  // 拒绝 IP 字面量（IPv4 纯数字点）
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return null;
  if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(host)) return null;
  // 拒绝 localhost
  if (host === 'localhost' || host.startsWith('localhost.') || host.endsWith('.localhost')) return null;
  // 拒绝Fall自家域名（避免卡脚本打到自家 API）
  if (host === 'fall.com' || host.endsWith('.fall.com')) return null;
  if (host === 'fall.cn' || host.endsWith('.fall.cn')) return null;
  // 拒绝本站主机（location.host）：任何调用点都无法绕过，避免卡脚本打到自家页面/API
  const selfHost = typeof location !== 'undefined' ? String(location.host || '').toLowerCase() : '';
  if (selfHost && (host === selfHost || host.endsWith(`.${selfHost}`))) return null;
  return host;
}

/** 一〇二七批·从文档文本提取所有字面 https 主机（含脚本字符串里的 API 地址），去重、过滤、上限 16。 */
export function literalHttpsHosts(text: unknown): string[] {
  const source = String(text || '');
  const seen = new Set<string>();
  // 匹配 https://host[:port]，不匹配 http://
  const re = /https:\/\/([a-z0-9.-]+(:\d+)?)/gi;
  for (const m of source.matchAll(re)) {
    const host = normalizeNetworkHost(m[1]);
    if (host) seen.add(host);
    if (seen.size >= 16) break;
  }
  return Array.from(seen);
}

/** 一〇二七批·卡联网开关：按 net 参数构造子文档 CSP。
 *  关闭（缺省/allow=false）时逐字节等于旧 CHILD_FRAME_CSP；开启时按 C 混合方案放宽：
 *  img/media 放开 https:（覆盖运行时 CDN）；connect-src/font-src/style-src 用静态白名单；script-src 不放外链。 */
export function buildChildFrameCsp(net?: { allow: boolean; hosts: string[] }): string {
  if (!net || !net.allow) return CHILD_FRAME_CSP;
  // hosts 再走一次 normalizeNetworkHost（任何调用点都无法绕过过滤/本站排除）
  const hosts = (net.hosts || []).map(normalizeNetworkHost).filter((h): h is string => !!h).slice(0, 16);
  const hostSources = hosts.map(h => `https://${h}`).join(' ');
  const connectSrc = hosts.length ? `connect-src ${hostSources}` : "connect-src 'none'";
  const fontSrc = `font-src data: blob:${hosts.length ? ` ${hostSources}` : ''}`;
  const styleSrc = `style-src 'unsafe-inline'${hosts.length ? ` ${hostSources}` : ''}`;
  return `default-src 'none'; script-src 'unsafe-inline'; ${styleSrc}; img-src data: blob: https:; media-src data: blob: https:; ${fontSrc}; ${connectSrc}; frame-src 'none'; worker-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'`;
}

/**
 * 角色HTML只在固定的二层 srcdoc 中运行。顶层虽为既有小镇保留一个域名，
 * 角色脚本实际受外壳和子文档两层 CSP 约束，不能借小镇、资源标签或二次 Blob 外传。
 */
export function isolatedFrameHostDocument(childHtml: string, options?: { allowTemplateEvaluation?: boolean; allowLocalMedia?: boolean; net?: { allow: boolean; hosts: string[] } }): string {
  // 只有固定的 EJS 编译器需要 AsyncFunction；普通卡片仍保持禁止 eval 的原策略。
  let childPolicy = buildChildFrameCsp(options?.net);
  if (options?.allowTemplateEvaluation) {
    childPolicy = childPolicy.replace("script-src 'unsafe-inline'", "script-src 'unsafe-inline' 'unsafe-eval'").replace("worker-src 'none'", 'worker-src blob:');
  }
  // 角色原文不能和 CSP 放进同一次 HTML 解析：浏览器预加载扫描器可能在读到策略前先请求后面的
  // img/link。固定启动页先完成 CSP，再把原文作为转义后的字符串用 DOMParser 挂载，最后只重启
  // 内联脚本。这样保留卡片交互，又不给静态资源、动态 fetch 或二次 blob 页面抢跑的机会。
  const safeSource = JSON.stringify(String(childHtml || ''))
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  // 内层文档也必须声明支持昼夜双 scheme：父页根元素按主题写 color-scheme(dark/light)，
  // 嵌入文档的 scheme 若不含嵌入方的已用 scheme，浏览器会把嵌套画布强制涂成不透明白（手机端
  // 表现为卡片四周白边/白底空白）。声明 light dark 后子文档随嵌入方取任一已用 scheme，
  // 画布保持透明；!important 防卡自带根元素 style 反向收窄。
  const securedChild = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${childPolicy}"><style>html{color-scheme:light dark!important}</style><style data-tavo-touch-bridge>canvas,[onpointerdown],[onpointermove],[onmousedown],[onmousemove]{touch-action:none!important;-webkit-user-select:none!important;user-select:none!important;-webkit-touch-callout:none!important}</style><script data-tavo-jquery-shim>
// 酒馆卡片普遍按 SillyTavern 内置 jQuery 编写；卡作者的 CDN 脚本被策略拦掉后 $ 未定义，
// 会让整段卡片脚本在第一行就死掉，面板只剩空壳。补一个覆盖常用 API 面的迷你实现：
// 纯 DOM、零网络调用，只给作者写法一个可执行地基，不放宽任何内容策略。
(function installTavernJQuery(){
if(window.jQuery||window.$)return;
function JQ(list){var i;for(i=0;i<list.length;i++)this[i]=list[i];this.length=list.length}
function arr(v){return Array.prototype.slice.call(v||[])}
function ready(fn){if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',fn);else setTimeout(fn,0)}
function camel(k){return String(k).replace(/-([a-z])/g,function(_,c){return c.toUpperCase()})}
function kebab(k){return String(k).replace(/[A-Z]/g,function(c){return '-'+c.toLowerCase()})}
function resolve(sel,ctx){ctx=ctx||document;
 if(sel==null)return[];
 if(sel instanceof JQ)return sel.toArray();
 if(sel===window||sel===document||sel.nodeType)return[sel];
 if(Array.isArray(sel)||(typeof NodeList!=='undefined'&&sel instanceof NodeList)||(typeof HTMLCollection!=='undefined'&&sel instanceof HTMLCollection))return arr(sel);
 if(typeof sel==='string'){var t=sel.trim();
  if(t.charAt(0)==='<'){var tpl=document.createElement('template');tpl.innerHTML=t;return arr(tpl.content.childNodes)}
  try{return arr(ctx.querySelectorAll(t))}catch(e){return[]}}
 return[]}
var dataStore=typeof WeakMap!=='undefined'?new WeakMap():null;
function storeOf(el){var d=dataStore?dataStore.get(el):null;if(!d){d={};if(dataStore)dataStore.set(el,d)}return d}
function dataGet(el,key){var s=dataStore?dataStore.get(el):null;if(s&&key in s)return s[key];
 var v=el&&el.dataset?el.dataset[camel(key)]:undefined;if(v!==undefined){try{return JSON.parse(v)}catch(e){}return v}
 return s?s[key]:undefined}
function handlerList(el){var s=storeOf(el);if(!s.__h)s.__h=[];return s.__h}
function bindOne(el,type,sel,data,fn){var wrapped=function(event){
  if(sel){var t=event.target||event.srcElement,hit=t&&t.closest?t.closest(sel):null;
   if(!hit)return;
   if(el!==document&&el!==window&&el!==document.documentElement&&el.contains&&!el.contains(hit))return;
   event.delegateTarget=hit;try{return fn.call(hit,event)}finally{delete event.delegateTarget}}
  return fn.call(el,event)};
 handlerList(el).push({type:type,sel:sel,fn:fn,wrapped:wrapped});el.addEventListener(type,wrapped)}
function nodesOf(item){if(item==null)return[];
 if(item instanceof JQ)return item.toArray();
 if(typeof item==='string'){var t=document.createElement('template');t.innerHTML=item;return arr(t.content.childNodes)}
 if(item.nodeType)return[item];return arr(item)}
JQ.prototype={
 constructor:JQ,jquery:'tavo-mini',length:0,
 toArray:function(){return arr(this)},get:function(i){return i==null?this.toArray():(i<0?this[this.length+i]:this[i])},
 eq:function(i){return new JQ(this.get(i)?[this.get(i)]:[])},first:function(){return this.eq(0)},last:function(){return this.eq(-1)},
 slice:function(){return new JQ(Array.prototype.slice.apply(this.toArray(),arguments))},
 index:function(el){var n=resolve(el)[0];return n?this.toArray().indexOf(n):-1},
 each:function(fn){for(var i=0;i<this.length;i++)if(fn.call(this[i],i,this[i])===false)break;return this},
 map:function(fn){var out=[];for(var i=0;i<this.length;i++){var v=fn.call(this[i],i,this[i]);if(v!=null)out.push(v)}return new JQ(out)},
 pushStack:function(list){var n=new JQ(list);n.prevObject=this;return n},
 end:function(){return this.prevObject||new JQ([])},
 find:function(sel){var out=[];this.each(function(_,el){if(el.querySelectorAll)out=out.concat(arr(el.querySelectorAll(sel)))});return new JQ(out)},
 filter:function(f){var list;if(typeof f==='function')list=this.toArray().filter(function(el,i){return f.call(el,i,el)});else{var m=resolve(f);list=this.toArray().filter(function(el){return m.indexOf(el)>=0||matches(el,f)})}return new JQ(list)},
 not:function(f){var keep=this.filter(f).toArray();return new JQ(this.toArray().filter(function(el){return keep.indexOf(el)<0}))},
 is:function(f){if(!this.length)return false;if(typeof f==='function')return !!f.call(this[0],0,this[0]);return matches(this[0],f)},
 has:function(sel){return this.filter(function(el){return !!(el.querySelector&&el.querySelector(sel))})},
 children:function(sel){var out=[];this.each(function(_,el){out=out.concat(arr(el.children))});return sel?new JQ(out).filter(sel):new JQ(out)},
 parent:function(sel){var out=[];this.each(function(_,el){if(el.parentElement&&out.indexOf(el.parentElement)<0)out.push(el.parentElement)});return sel?new JQ(out).filter(sel):new JQ(out)},
 parents:function(sel){var out=[];this.each(function(_,el){var p=el.parentElement;while(p){if(out.indexOf(p)<0)out.push(p);p=p.parentElement}});return sel?new JQ(out).filter(sel):new JQ(out)},
 closest:function(sel){var out=[];this.each(function(_,el){var c=el.closest?el.closest(sel):null;if(c)out.push(c)});return new JQ(out)},
 next:function(sel){var out=this.toArray().map(function(el){return el.nextElementSibling}).filter(Boolean);return sel?new JQ(out).filter(sel):new JQ(out)},
 prev:function(sel){var out=this.toArray().map(function(el){return el.previousElementSibling}).filter(Boolean);return sel?new JQ(out).filter(sel):new JQ(out)},
 siblings:function(sel){var out=[];this.each(function(_,el){out=out.concat(arr(el.parentElement?el.parentElement.children:[]).filter(function(n){return n!==el}))});return sel?new JQ(out).filter(sel):new JQ(out)},
 contents:function(){var out=[];this.each(function(_,el){out=out.concat(arr(el.childNodes))});return new JQ(out)},
 addClass:function(v){var names=String(v||'').split(/\s+/).filter(Boolean);return this.each(function(_,el){names.forEach(function(n){el.classList.add(n)})})},
 removeClass:function(v){if(v==null)return this.each(function(_,el){el.className=''});var names=String(v).split(/\s+/).filter(Boolean);return this.each(function(_,el){names.forEach(function(n){el.classList.remove(n)})})},
 toggleClass:function(v,force){var names=String(v||'').split(/\s+/).filter(Boolean);return this.each(function(_,el){names.forEach(function(n){el.classList.toggle(n,force)})})},
 hasClass:function(v){return !!(this.length&&this[0].classList.contains(String(v).trim()))},
 attr:function(k,v){if(v===undefined)return this.length?this[0].getAttribute(k):undefined;return this.each(function(_,el){el.setAttribute(k,v)})},
 removeAttr:function(k){return this.each(function(_,el){el.removeAttribute(k)})},
 prop:function(k,v){if(v===undefined)return this.length?this[0][k]:undefined;return this.each(function(_,el){el[k]=v})},
 val:function(v){if(v===undefined)return this.length?this[0].value:undefined;return this.each(function(_,el){el.value=v})},
 data:function(k,v){if(k&&typeof k==='object')return this.each(function(_,el){var s=storeOf(el);Object.keys(k).forEach(function(key){s[key]=k[key]})});
  if(v===undefined)return this.length?dataGet(this[0],k):undefined;return this.each(function(_,el){storeOf(el)[k]=v})},
 removeData:function(k){return this.each(function(_,el){var s=dataStore?dataStore.get(el):null;if(s)delete s[k]})},
 text:function(v){if(v===undefined)return this.map(function(_,el){return el.textContent||''}).toArray().join('');return this.each(function(_,el){el.textContent=v})},
 html:function(v){if(v===undefined)return this.length?this[0].innerHTML:undefined;return this.each(function(_,el){el.innerHTML=v})},
 css:function(k,v){if(typeof k==='string'&&v===undefined)return this.length?getComputedStyle(this[0]).getPropertyValue(kebab(k))||this[0].style[k]:undefined;
  var props=typeof k==='object'?k:(function(){var o={};o[k]=v;return o})();return this.each(function(_,el){Object.keys(props).forEach(function(p){el.style.setProperty(kebab(p),String(props[p]))})})},
 append:function(){var items=arr(arguments);return this.each(function(i,el){items.forEach(function(it){nodesOf(it).forEach(function(n){el.appendChild(i?n.cloneNode(true):n)})})})},
 prepend:function(){var items=arr(arguments);return this.each(function(i,el){items.forEach(function(it){nodesOf(it).forEach(function(n){el.insertBefore(i?n.cloneNode(true):n,el.firstChild)})})})},
 before:function(){var items=arr(arguments);return this.each(function(i,el){items.forEach(function(it){nodesOf(it).forEach(function(n){if(el.parentNode)el.parentNode.insertBefore(i?n.cloneNode(true):n,el)})})})},
 after:function(){var items=arr(arguments);return this.each(function(i,el){items.forEach(function(it){nodesOf(it).forEach(function(n){if(el.parentNode)el.parentNode.insertBefore(i?n.cloneNode(true):n,el.nextSibling)})})})},
 appendTo:function(t){var targets=resolve(t);this.each(function(_,el){targets.forEach(function(tg,i){tg.appendChild(i?el.cloneNode(true):el)})});return this},
 prependTo:function(t){var targets=resolve(t);this.each(function(_,el){targets.forEach(function(tg,i){tg.insertBefore(i?el.cloneNode(true):el,tg.firstChild)})});return this},
 insertAfter:function(t){var targets=resolve(t);this.each(function(_,el){targets.forEach(function(tg,i){if(tg.parentNode)tg.parentNode.insertBefore(i?el.cloneNode(true):el,tg.nextSibling)})});return this},
 insertBefore:function(t){var targets=resolve(t);this.each(function(_,el){targets.forEach(function(tg,i){if(tg.parentNode)tg.parentNode.insertBefore(i?el.cloneNode(true):el,tg)})});return this},
 remove:function(){return this.each(function(_,el){if(el.parentNode)el.parentNode.removeChild(el)})},
 detach:function(){return this.remove()},
 empty:function(){return this.each(function(_,el){el.innerHTML=''})},
 clone:function(){return new JQ(this.toArray().map(function(el){return el.cloneNode(true)}))},
 replaceWith:function(v){return this.each(function(i,el){nodesOf(v).forEach(function(n){if(el.parentNode)el.parentNode.insertBefore(i?n.cloneNode(true):n,el)});if(el.parentNode)el.parentNode.removeChild(el)})},
 on:function(){var ev=String(arguments[0]||''),i=1,sel=null,data=null;
  if(typeof arguments[i]==='string'){sel=arguments[i];i++}
  if(arguments[i]!==undefined&&typeof arguments[i]!=='function'){data=arguments[i];i++}
  var fn=arguments[i];if(typeof fn!=='function')return this;
  var types=ev.split(/\s+/).filter(Boolean);
  return this.each(function(_,el){types.forEach(function(type){bindOne(el,type.split('.')[0],sel,data,fn)})})},
 one:function(){var self=this,args=arr(arguments),fn=args[args.length-1];args[args.length-1]=function(event){self.off(args[0]);return fn.call(this,event)};return this.on.apply(this,args)},
 off:function(ev,fn){var types=String(ev||'').split(/\s+/).filter(Boolean).map(function(t){return t.split('.')[0]});
  return this.each(function(_,el){var list=handlerList(el);for(var i=list.length-1;i>=0;i--){var h=list[i];
   if(types.length&&types.indexOf(h.type)<0)continue;if(fn&&h.fn!==fn)continue;
   el.removeEventListener(h.type,h.wrapped);list.splice(i,1)}})},
 trigger:function(type,data){return this.each(function(_,el){try{el.dispatchEvent(new CustomEvent(type,{bubbles:true,detail:data}))}catch(e){try{el.dispatchEvent(new Event(type,{bubbles:true}))}catch(_){}}})},
 triggerHandler:function(type,data){var list=this.length?handlerList(this[0]):[];var out;list.forEach(function(h){if(h.type===type)out=h.fn.call(null,new Event(type),data)});return out},
 show:function(){return this.each(function(_,el){el.style.display=''})},
 hide:function(){return this.each(function(_,el){el.style.display='none'})},
 toggle:function(v){return this.each(function(_,el){var hidden=getComputedStyle(el).display==='none';var show=v===undefined?hidden:!!v;el.style.display=show?'':'none'})},
 fadeIn:function(d,cb){return this.show().finishCb(cb)},
 fadeOut:function(d,cb){return this.hide().finishCb(cb)},
 fadeToggle:function(d,cb){return this.toggle().finishCb(cb)},
 fadeTo:function(d,op,cb){return this.each(function(_,el){el.style.opacity=String(op)}).finishCb(cb)},
 slideUp:function(d,cb){return this.hide().finishCb(cb)},
 slideDown:function(d,cb){return this.show().finishCb(cb)},
 slideToggle:function(d,cb){return this.toggle().finishCb(cb)},
 finishCb:function(cb){if(typeof cb==='function')this.each(function(_,el){cb.call(el)});return this},
 animate:function(props,duration,cb){var done=typeof duration==='function'?duration:cb;return this.css(props).finishCb(done)},
 stop:function(){return this},finish:function(){return this},
 width:function(){return this.length?this[0].offsetWidth:undefined},height:function(){return this.length?this[0].offsetHeight:undefined},
 innerWidth:function(){return this.length?this[0].clientWidth:undefined},innerHeight:function(){return this.length?this[0].clientHeight:undefined},
 outerWidth:function(){return this.length?this[0].offsetWidth:undefined},outerHeight:function(){return this.length?this[0].offsetHeight:undefined},
 scrollTop:function(v){if(v===undefined)return this.length?(this[0]===window||this[0]===document?window.scrollY:this[0].scrollTop):undefined;return this.each(function(_,el){if(el===window||el===document)window.scrollTo(0,v);else el.scrollTop=v})},
 scrollLeft:function(v){if(v===undefined)return this.length?(this[0]===window||this[0]===document?window.scrollX:this[0].scrollLeft):undefined;return this.each(function(_,el){if(el===window||el===document)window.scrollTo(v,window.scrollY);else el.scrollLeft=v})},
 offset:function(){if(!this.length)return undefined;var r=this[0].getBoundingClientRect();return{top:r.top+window.scrollY,left:r.left+window.scrollX}},
 position:function(){if(!this.length)return undefined;var r=this[0].getBoundingClientRect(),p=this[0].offsetParent?this[0].offsetParent.getBoundingClientRect():{top:0,left:0};return{top:r.top-p.top,left:r.left-p.left}},
 serialize:function(){return this.map(function(_,el){return el.tagName==='FORM'?arr(el.elements).filter(function(i){return i.name&&!i.disabled}).map(function(i){return encodeURIComponent(i.name)+'='+encodeURIComponent(i.value)}).join('&'):''}).toArray().join('&')},
 serializeArray:function(){var out=[];this.each(function(_,el){if(el.tagName==='FORM')arr(el.elements).forEach(function(i){if(i.name&&!i.disabled)out.push({name:i.name,value:i.value})})});return out},
 hover:function(over,out){return this.on('mouseenter',over).on('mouseleave',out||over)},
 ready:function(fn){ready(fn);return this},
 focus:function(){return this.each(function(_,el){if(el.focus)el.focus()})},
 blur:function(){return this.each(function(_,el){if(el.blur)el.blur()})},
 select:function(){return this.each(function(_,el){if(el.select)el.select()})},
 submit:function(){return this.each(function(_,el){if(el.requestSubmit)el.requestSubmit();else if(el.submit)el.submit()})},
};
function matches(el,sel){if(!el||el.nodeType!==1)return false;
 if(typeof sel==='function')return !!sel.call(el,el);
 if(typeof sel==='string'){var m=el.matches||el.webkitMatchesSelector||el.msMatchesSelector;return m?m.call(el,sel):false}
 var nodes=resolve(sel);return nodes.indexOf(el)>=0}
['click','dblclick','contextmenu','mousedown','mouseup','mousemove','mouseover','mouseout','mouseenter','mouseleave','keydown','keypress','keyup','change','input','scroll','resize'].forEach(function(name){
 JQ.prototype[name]=function(fn){if(typeof fn==='function')return this.on(name,fn);return this.trigger(name)}});
function JQuery(sel,ctx){if(typeof sel==='function'){ready(sel);return new JQ([])}return new JQ(resolve(sel,ctx))}
JQuery.fn=JQ.prototype;JQuery.prototype=JQ.prototype;
JQuery.extend=JQuery.fn.extend=function(){var deep=false,i=0,target={};
 if(arguments[0]===true){deep=true;i=1}
 target=arguments[i]||{};i++;
 for(;i<arguments.length;i++){var src=arguments[i];if(!src)continue;Object.keys(src).forEach(function(k){var v=src[k];
  if(deep&&v&&typeof v==='object'&&!Array.isArray(v)&&v.nodeType!==1){var base=target[k]&&typeof target[k]==='object'?target[k]:{};target[k]=JQuery.extend(true,base,v)}
  else target[k]=v})}
 return target};
JQuery.each=function(obj,fn){var i;if(Array.isArray(obj)||(obj&&typeof obj.length==='number'&&typeof obj!=='string')){for(i=0;i<obj.length;i++)if(fn.call(obj[i],i,obj[i])===false)break}else for(i in obj)if(fn.call(obj[i],i,obj[i])===false)break;return obj};
JQuery.map=function(obj,fn){var out=[];JQuery.each(obj,function(i,v){var r=fn.call(v,v,i);if(r!=null)out.push(r)});return out};
JQuery.grep=function(list,fn,inv){return(list||[]).filter(function(v,i){return inv?!fn.call(v,v,i):!!fn.call(v,v,i)})};
JQuery.inArray=function(v,list){return(list||[]).indexOf(v)};
JQuery.merge=function(a,b){var out=arr(a);arr(b).forEach(function(v){out.push(v)});return out};
JQuery.makeArray=arr;JQuery.trim=function(s){return String(s).trim()};
JQuery.isArray=Array.isArray;JQuery.isFunction=function(v){return typeof v==='function'};
JQuery.isPlainObject=function(v){return !!v&&typeof v==='object'&&!Array.isArray(v)&&v.nodeType===undefined};
JQuery.isEmptyObject=function(o){return !o||Object.keys(o).length===0};
JQuery.isNumeric=function(v){return !isNaN(parseFloat(v))&&isFinite(v)};
JQuery.parseHTML=function(html){return resolve(html)};
JQuery.param=function(obj){return Object.keys(obj||{}).map(function(k){return encodeURIComponent(k)+'='+encodeURIComponent(obj[k])}).join('&')};
JQuery.noConflict=function(){return JQuery};
JQuery.ajaxSetup=function(){};
JQuery.getScript=function(url,success){var err=new Error('沙箱不加载外部脚本');if(typeof success==='function')setTimeout(function(){/* 不执行 */},0);return JQuery.ajax({url:url})};
// $.ajax 等走真实 fetch：沙箱 CSP 仍决定放行与否——离线卡片自然走失败回调路径，语义照旧。
function jqFetch(url,opts){var promise=Promise.resolve().then(function(){return fetch(url,opts)});
 var xhr={readyState:4,status:0,then:function(a,b){return promise.then(a,b)},catch:function(b){return promise.catch(b)},
  done:function(fn){promise.then(function(r){return r.text().then(function(t){fn(t,'success',xhr)})});return xhr},
  fail:function(fn){promise.catch(function(e){fn(xhr,'error',String(e&&e.message||e))});return xhr},
  always:function(fn){promise.then(function(){fn(xhr,'success')},function(){fn(xhr,'error')});return xhr}};
 return xhr}
JQuery.ajax=function(urlOrOpts,opts){var o=typeof urlOrOpts==='string'?JQuery.extend({url:urlOrOpts},opts||{}):(urlOrOpts||{});
 var xhr=jqFetch(o.url||'',{method:o.method||o.type||'GET',headers:o.headers,body:o.data&&o.method!=='GET'?o.data:undefined});
 var promise=xhr.then;
 if(o.success)xhr.done(function(t,s,x){o.success(t,s,x)});
 if(o.error)xhr.fail(function(x,s,e){o.error(x,s,e)});
 if(o.complete)xhr.always(function(x,s){o.complete(x,s)});
 return xhr};
JQuery.get=function(url,data,success,type){if(typeof data==='function'){success=data;data=undefined}
 var x=jqFetch(url);if(success)x.done(function(t){success(t,'success',x)});return x};
JQuery.getJSON=function(url,data,success){if(typeof data==='function'){success=data;data=undefined}
 var x=jqFetch(url);if(success)x.then(function(r){return r.json()}).then(function(j){success(j,'success',x)});return x};
JQuery.post=function(url,data,success,type){if(typeof data==='function'){success=data;data=undefined}
 var x=jqFetch(url,{method:'POST',body:typeof data==='string'?data:JQuery.param(data)});if(success)x.done(function(t){success(t,'success',x)});return x};
window.jQuery=window.$=JQuery;
})();
<\/script></head><body><script>(function(){
var source=${safeSource},parsed=new DOMParser().parseFromString(source,'text/html'),current=document.currentScript;
// 整视口小游戏兼容垫片 installSandboxCanvasCompat：必须在下方卡/页面脚本复活之前装好。
// ① 旧引擎（如 iOS<16）没有 CanvasRenderingContext2D.roundRect——只补缺失、不覆盖原生，
//    半径支持数字或 1~4 元数组（含 {x,y} 椭圆角），角弧用 arcTo（椭圆角退到 ellipse）。
// ② 角色页常写 cv.width=innerWidth*dpr 却不给 CSS 尺寸，dpr≥2 时画布被放大成 dpr 倍、
//    只剩左上角可见。等页面脚本跑完（load/rAF/resize）再量：计算宽仍等于属性宽、且属性宽
//    超出视口的画布才补 style 尺寸=属性值/devicePixelRatio——只改显示尺寸，不动属性值，
//    画面保留；作者自己写过 CSS 宽高的一律不碰。
(function installSandboxCanvasCompat(){
try{
if(typeof CanvasRenderingContext2D!=='undefined'&&!CanvasRenderingContext2D.prototype.roundRect){
  var rrPair=function(v){
    if(typeof v==='number')return isFinite(v)?{x:v,y:v}:{x:0,y:0};
    if(v&&typeof v==='object'){var rx=typeof v.x==='number'&&isFinite(v.x)?v.x:0;var ry=typeof v.y==='number'&&isFinite(v.y)?v.y:rx;return{x:rx,y:ry}}
    return{x:0,y:0}};
  CanvasRenderingContext2D.prototype.roundRect=function(x,y,w,h,radii){
    var list=radii===undefined?[0]:(Array.isArray(radii)?radii.slice(0,4):[radii]);
    if(!list.length)throw new RangeError('roundRect: radii 需要 1 到 4 个值');
    var tl=rrPair(list[0]),tr=rrPair(list.length>1?list[1]:list[0]),br=rrPair(list.length>2?list[2]:list[0]),bl=rrPair(list.length>3?list[3]:(list.length>1?list[1]:list[0]));
    for(var rc=[tl,tr,br,bl],i=0;i<4;i++){if(rc[i].x<0||rc[i].y<0)throw new RangeError('roundRect: 半径不能为负')}
    x=+x;y=+y;w=+w;h=+h;
    if(w<0){x+=w;w=-w}if(h<0){y+=h;h=-h}
    var scale=1;
    if(tl.x+tr.x>0&&tl.x+tr.x>w)scale=Math.min(scale,w/(tl.x+tr.x));
    if(bl.x+br.x>0&&bl.x+br.x>w)scale=Math.min(scale,w/(bl.x+br.x));
    if(tl.y+bl.y>0&&tl.y+bl.y>h)scale=Math.min(scale,h/(tl.y+bl.y));
    if(tr.y+br.y>0&&tr.y+br.y>h)scale=Math.min(scale,h/(tr.y+br.y));
    if(scale<1)for(i=0;i<4;i++){rc[i].x*=scale;rc[i].y*=scale}
    this.moveTo(x+tl.x,y);this.lineTo(x+w-tr.x,y);
    if(tr.x||tr.y){if(Math.abs(tr.x-tr.y)<0.01)this.arcTo(x+w,y,x+w,y+tr.y,tr.x);else this.ellipse(x+w-tr.x,y+tr.y,tr.x,tr.y,0,-Math.PI/2,0)}
    this.lineTo(x+w,y+h-br.y);
    if(br.x||br.y){if(Math.abs(br.x-br.y)<0.01)this.arcTo(x+w,y+h,x+w-br.x,y+h,br.x);else this.ellipse(x+w-br.x,y+h-br.y,br.x,br.y,0,0,Math.PI/2)}
    this.lineTo(x+bl.x,y+h);
    if(bl.x||bl.y){if(Math.abs(bl.x-bl.y)<0.01)this.arcTo(x,y+h,x,y+h-bl.y,bl.x);else this.ellipse(x+bl.x,y+h-bl.y,bl.x,bl.y,0,Math.PI/2,Math.PI)}
    this.lineTo(x,y+tl.y);
    if(tl.x||tl.y){if(Math.abs(tl.x-tl.y)<0.01)this.arcTo(x,y,x+tl.x,y,tl.x);else this.ellipse(x+tl.x,y+tl.y,tl.x,tl.y,0,Math.PI,Math.PI*1.5)}
    this.closePath();
  };
}
// HiDPI 画布兜底：属性宽按 dpr 放大但没有 CSS 尺寸的画布，按视口可见尺寸显示。
var pgyCanvasFit=typeof WeakMap!=='undefined'?new WeakMap():null;
function pgyFitCanvas(cv){
  var aw=cv.width,ah=cv.height;
  if(!aw||!ah||!cv.style)return;
  var prev=pgyCanvasFit?pgyCanvasFit.get(cv):null;
  if(prev&&(prev.w!==aw||prev.h!==ah||(!cv.style.width&&!cv.style.maxWidth&&!cv.style.maxHeight))){
    cv.style.width='';cv.style.height='';cv.style.maxWidth='';cv.style.maxHeight='';
    if(pgyCanvasFit)pgyCanvasFit.delete(cv);prev=null;
  }
  if(prev)return;
  if(cv.style.width||cv.style.height)return;
  var cssW=parseFloat(getComputedStyle(cv).width)||0;
  if(!(aw>window.innerWidth+4&&Math.abs(cssW-aw)<=1))return;
  var dpr=window.devicePixelRatio||1;
  cv.style.width=aw/dpr+'px';cv.style.height=ah/dpr+'px';cv.style.maxWidth='100%';cv.style.maxHeight='100%';
  if(pgyCanvasFit)pgyCanvasFit.set(cv,{w:aw,h:ah});
}
function pgyFitAllCanvas(){try{var list=document.querySelectorAll('canvas');for(var i=0;i<list.length;i++)pgyFitCanvas(list[i])}catch(e){}}
function pgyQueueCanvasFit(){
  try{requestAnimationFrame(function(){pgyFitAllCanvas()})}catch(e){setTimeout(pgyFitAllCanvas,60)}
  setTimeout(pgyFitAllCanvas,320);setTimeout(pgyFitAllCanvas,1200);
}
pgyQueueCanvasFit();
addEventListener('load',pgyQueueCanvasFit);
addEventListener('resize',pgyQueueCanvasFit);
}catch(e){}
})();
// 很多角色页仍只监听 mouse*。在原页脚本注册事件前记下真正的交互元素，
// 手机触摸时只桥接这些元素（以及 canvas），不吞掉普通正文的上下滚动。
var nativeAdd=EventTarget.prototype.addEventListener,mouseTargets=new WeakMap();
EventTarget.prototype.addEventListener=function(type,listener,options){
  var kind=String(type||'').toLowerCase();
  if((kind==='mousedown'||kind==='mousemove'||kind==='mouseup'||kind==='pointerdown'||kind==='pointermove'||kind==='pointerup'||kind==='pointercancel'||kind==='touchstart'||kind==='touchmove'||kind==='touchend'||kind==='touchcancel')&&this&&this.nodeType===1){
    var kinds=mouseTargets.get(this);if(!kinds){kinds={};mouseTargets.set(this,kinds)}kinds[kind]=true;
    if(kind.indexOf('mouse')===0||kind.indexOf('pointer')===0){try{this.style.setProperty('touch-action','none','important');this.style.setProperty('-webkit-user-select','none','important');this.style.setProperty('user-select','none','important');this.style.setProperty('-webkit-touch-callout','none','important')}catch(e){}}
  }
  return nativeAdd.call(this,type,listener,options);
};
// 某些旧 WebView 会发送 touch* 却不发送 pointer*。合成 PointerEvent 时，页面里的
// setPointerCapture 也要成功，否则常见的“按下后立即捕获”代码会抛错并中断写字。
var syntheticPointers={},syntheticCaptures=new Map(),nativeSetCapture=Element.prototype.setPointerCapture,nativeReleaseCapture=Element.prototype.releasePointerCapture,nativeHasCapture=Element.prototype.hasPointerCapture;
Element.prototype.setPointerCapture=function(id){if(syntheticPointers[id]){syntheticCaptures.set(id,this);return}if(nativeSetCapture)return nativeSetCapture.call(this,id)};
Element.prototype.releasePointerCapture=function(id){if(syntheticPointers[id]){syntheticCaptures.delete(id);return}if(nativeReleaseCapture)return nativeReleaseCapture.call(this,id)};
Element.prototype.hasPointerCapture=function(id){if(syntheticPointers[id])return syntheticCaptures.get(id)===this;return nativeHasCapture?nativeHasCapture.call(this,id):false};
var lastTrustedPointerAt=0,lastTrustedPointerTarget=null;
nativeAdd.call(document,'pointerdown',function(event){if(event.isTrusted){lastTrustedPointerAt=Date.now();lastTrustedPointerTarget=event.target}},true);
// 允许正常的确认/输入交互，但给恶意或失控页面的同步弹窗循环加硬上限。
var nativeConfirm=window.confirm.bind(window),nativePrompt=window.prompt.bind(window),modalWindowAt=0,modalCount=0;
function allowModal(){var now=Date.now();if(now-modalWindowAt>10000){modalWindowAt=now;modalCount=0}modalCount+=1;return modalCount<=6}
window.confirm=function(message){return allowModal()?nativeConfirm(String(message||'')):false};
window.prompt=function(message,value){return allowModal()?nativePrompt(String(message||''),value==null?'':String(value)):null};
parsed.querySelectorAll('base,meta[http-equiv="refresh" i]').forEach(function(node){node.remove()});
// opaque sandbox frames cannot access the browser Storage area.  A surprising
// number of generated mini-pages read localStorage at module start, so one
// SecurityError otherwise aborts the rest of their click handlers before the
// page becomes interactive.  Keep a per-frame in-memory substitute; this is
// deliberately not bridged to the host and is safe to discard on reload.
(function installEphemeralStorage(){
  function createStorage(){var data=Object.create(null);return {
    get length(){return Object.keys(data).length},
    key:function(index){return Object.keys(data)[Number(index)]||null},
    getItem:function(key){key=String(key);return Object.prototype.hasOwnProperty.call(data,key)?data[key]:null},
    setItem:function(key,value){data[String(key)]=String(value)},
    removeItem:function(key){delete data[String(key)]},
    clear:function(){Object.keys(data).forEach(function(key){delete data[key]})}
  }};
  ['localStorage','sessionStorage'].forEach(function(name){
    try{void window[name]}catch(error){try{Object.defineProperty(window,name,{configurable:true,enumerable:true,value:createStorage()})}catch(ignore){}}
  });
})();
// 禁脚本路径已由上游消毒；进入可执行沙箱时必须保留 html/body 上的 on*，否则页面看得见却点不动。
function copyAttrs(from,to){Array.prototype.forEach.call(from.attributes||[],function(attr){to.setAttribute(attr.name,attr.value)})}
copyAttrs(parsed.documentElement,document.documentElement);copyAttrs(parsed.body,document.body);
document.head.insertAdjacentHTML('beforeend',parsed.head.innerHTML);document.body.insertAdjacentHTML('beforeend',parsed.body.innerHTML);
Array.prototype.forEach.call(document.querySelectorAll('script'),function(old){
  if(old===current)return;
  if(old.src){old.remove();return;}
  var fresh=document.createElement('script');
  Array.prototype.forEach.call(old.attributes,function(attr){if(attr.name.toLowerCase()!=='src')fresh.setAttribute(attr.name,attr.value)});
  fresh.textContent=old.textContent||'';old.replaceWith(fresh);
});
// 兼容 canvas、SVG、雾气/刮刮卡等自定义 div 的旧式 mouse 拖动。
// 原生按钮/链接仍交给浏览器生成 click，避免一次触摸触发两遍。
var touchMouseTarget=null,touchBridgeMode='',touchPointerId=0,touchStartX=0,touchStartY=0,touchMoved=false;
function hasMouseHandlers(node){
  var kinds=mouseTargets.get(node);
  return !!(kinds&&(kinds.mousedown||kinds.mousemove||kinds.mouseup))||typeof node.onmousedown==='function'||typeof node.onmousemove==='function'||typeof node.onmouseup==='function';
}
function hasPointerHandlers(node){var kinds=mouseTargets.get(node);return !!(kinds&&(kinds.pointerdown||kinds.pointermove||kinds.pointerup||kinds.pointercancel))||typeof node.onpointerdown==='function'||typeof node.onpointermove==='function'||typeof node.onpointerup==='function'||typeof node.onpointercancel==='function'}
function hasTouchHandlers(node){var kinds=mouseTargets.get(node);return !!(kinds&&(kinds.touchstart||kinds.touchmove||kinds.touchend||kinds.touchcancel))||typeof node.ontouchstart==='function'||typeof node.ontouchmove==='function'||typeof node.ontouchend==='function'||typeof node.ontouchcancel==='function'}
function findTouchMouseTarget(node){
  for(var currentNode=node;currentNode&&currentNode!==document.body&&currentNode!==document.documentElement;currentNode=currentNode.parentElement){
    if(hasTouchHandlers(currentNode))return {node:currentNode,mode:'native-touch'};
    if(hasPointerHandlers(currentNode))return {node:currentNode,mode:'pointer'};
    if(currentNode.tagName==='CANVAS'||hasMouseHandlers(currentNode))return {node:currentNode,mode:'mouse'};
  }
  return null;
}
function mouseFromTouch(name,event){
  if(!touchMouseTarget)return;var touch=(event.changedTouches&&event.changedTouches[0])||(event.touches&&event.touches[0]);if(!touch)return;
  touchMouseTarget.dispatchEvent(new MouseEvent(name,{bubbles:true,cancelable:true,view:window,clientX:touch.clientX,clientY:touch.clientY,screenX:touch.screenX,screenY:touch.screenY,button:0,buttons:name==='mouseup'?0:1}));
}
function pointerFromTouch(name,event){
  if(!touchMouseTarget)return;var touch=(event.changedTouches&&event.changedTouches[0])||(event.touches&&event.touches[0]);if(!touch)return;
  var dispatchTarget=syntheticCaptures.get(touchPointerId)||touchMouseTarget;
  var init={bubbles:true,cancelable:true,composed:true,view:window,pointerId:touchPointerId,pointerType:'touch',isPrimary:true,clientX:touch.clientX,clientY:touch.clientY,screenX:touch.screenX,screenY:touch.screenY,width:touch.radiusX?touch.radiusX*2:1,height:touch.radiusY?touch.radiusY*2:1,pressure:name==='pointerup'||name==='pointercancel'?0:(touch.force||0.5),button:0,buttons:name==='pointerup'||name==='pointercancel'?0:1};
  var pointerEvent=window.PointerEvent?new PointerEvent(name,init):new MouseEvent(name,init);
  if(!window.PointerEvent)try{Object.defineProperties(pointerEvent,{pointerId:{value:touchPointerId},pointerType:{value:'touch'},isPrimary:{value:true},pressure:{value:init.pressure}})}catch(e){}
  dispatchTarget.dispatchEvent(pointerEvent);
}
document.addEventListener('touchstart',function(event){
  var found=findTouchMouseTarget(event.target);if(!found||found.mode==='native-touch')return;
  touchMouseTarget=found.node;touchBridgeMode=found.mode;
  // 正常浏览器已经先送达真实 pointerdown 时不再合成，防止一笔画两遍。
  if(touchBridgeMode==='pointer'&&Date.now()-lastTrustedPointerAt<800&&(lastTrustedPointerTarget===touchMouseTarget||touchMouseTarget.contains(lastTrustedPointerTarget))){touchMouseTarget=null;touchBridgeMode='';return}
  var touch=event.changedTouches&&event.changedTouches[0];touchStartX=touch?touch.clientX:0;touchStartY=touch?touch.clientY:0;touchMoved=false;
  touchPointerId=(touch&&typeof touch.identifier==='number'?touch.identifier:0)+2;
  if(touchBridgeMode==='pointer'){syntheticPointers[touchPointerId]=true;pointerFromTouch('pointerdown',event)}else mouseFromTouch('mousedown',event);event.preventDefault();
},{passive:false});
document.addEventListener('touchmove',function(event){
  if(!touchMouseTarget)return;var touch=(event.changedTouches&&event.changedTouches[0])||(event.touches&&event.touches[0]);
  if(touch&&Math.hypot(touch.clientX-touchStartX,touch.clientY-touchStartY)>5)touchMoved=true;
  if(touchBridgeMode==='pointer')pointerFromTouch('pointermove',event);else mouseFromTouch('mousemove',event);event.preventDefault();
},{passive:false});
function finishTouch(event){
  if(!touchMouseTarget)return;var target=touchMouseTarget;
  if(touchBridgeMode==='pointer')pointerFromTouch(event.type==='touchcancel'?'pointercancel':'pointerup',event);else mouseFromTouch('mouseup',event);
  if(!touchMoved)target.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,view:window,button:0,buttons:0}));
  event.preventDefault();delete syntheticPointers[touchPointerId];syntheticCaptures.delete(touchPointerId);touchMouseTarget=null;touchBridgeMode='';
}
document.addEventListener('touchend',finishTouch,{passive:false});document.addEventListener('touchcancel',finishTouch,{passive:false});
// 本地submit处理器照常执行，但未接管的默认提交不能把卡片导航成错误页；CSP仍是网络硬闸。
nativeAdd.call(window,'submit',function(event){event.preventDefault()});
})();<\/script></body></html>`;
  const safeChild = JSON.stringify(securedChild)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  const safePolicy = JSON.stringify(childPolicy);
    // 外层宿主文档同理：声明 light dark 才能与 App 根元素的手动 color-scheme(dark/light)
  // 匹配，否则宿主画布在深色 App 主题下同样被强制涂白。
  // 一〇二七批·卡联网：内层 iframe 用 csp 属性设独立 CSP，外层不直接约束子文档请求；
  // 但为防某些实现把外层 CSP 作用于 srcdoc 子帧，外层同组资源指令同步放宽（关闭时逐字节不变）。
  const net = options?.net;
  // 外层宿主 CSP 同样用规范化后的 hosts（与 buildChildFrameCsp 同一份过滤结果）
  const hosts = net?.allow ? (net.hosts || []).map(normalizeNetworkHost).filter((h): h is string => !!h).slice(0, 16) : [];
  // Nested srcdoc inherits the host policy: permitting local media only in
  // the child cannot override default-src 'none' in this host document.
  // Explicit capability keeps legacy host output stable and grants no network.
  const hostImgMedia = net?.allow ? 'img-src data: blob: https:; media-src data: blob: https:' : options?.allowLocalMedia ? 'media-src data: blob:' : '';
  const hostSources = hosts.map(h => `https://${h}`).join(' ');
  const hostConnect = net?.allow ? (hosts.length ? `connect-src ${hostSources}` : "connect-src 'none'") : "connect-src 'none'";
  const hostFontStyle = net?.allow ? `font-src data: blob:${hosts.length ? ` ${hostSources}` : ''}; style-src 'unsafe-inline'${hosts.length ? ` ${hostSources}` : ''}` : "style-src 'unsafe-inline'";
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; ${hostImgMedia ? hostImgMedia + '; ' : ''}frame-src 'none'; ${hostFontStyle}; script-src 'unsafe-inline'${options?.allowTemplateEvaluation ? " 'unsafe-eval'" : ''}; worker-src ${options?.allowTemplateEvaluation ? 'blob:' : "'none'"}; ${hostConnect}; form-action 'none'; base-uri 'none'"><style>html{color-scheme:light dark}html,body,iframe{display:block;width:100%;height:100%;margin:0;border:0;background:transparent;overflow:hidden}iframe{color-scheme:light dark}</style></head><body><script>(function(){var html=${safeChild},policy=${safePolicy},inner=document.createElement('iframe');inner.setAttribute('sandbox','allow-scripts allow-modals allow-forms');inner.setAttribute('csp',policy);inner.setAttribute('title','隔离内容');addEventListener('message',function(event){if(event.source===inner.contentWindow){parent.postMessage(event.data,'*');return}if(event.source===parent&&inner.contentWindow)inner.contentWindow.postMessage(event.data,'*')});inner.srcdoc=html;document.body.appendChild(inner)})();<\/script></body></html>`;
}

/**
 * 沙箱内嵌脚本用的「可见内容贴底测高」源码片段：与滚动高不同，只量可见文字/控件/媒体及其邻近外框，
 * 卡片按独立网页写的 100vh 空壳、结尾空画布不会把 iframe 撑出大片空白；折叠 details 的隐藏内容不计。
 * position:fixed 元素：顶锚的按真实底边计入；底锚/双锚及其后代只计自身盒高——它们的 rect.bottom
 * ≈当前视口高，直接计入会让 iframe 高度自反馈持续追高。absolute 元素在文档流内，按真实盒计入。
 * 供 GameCardPlay 的轻量面板与 AdvancedMessageContent 的游戏卡视口共用同一份算法，避免两套口径漂移。
 */
export const FITTED_CONTENT_HEIGHT_SOURCE = `
function fittedContentHeight(){
  var meaningful='button,input,select,textarea,summary,img,picture,video,audio,canvas,svg,table,hr,[role="button"],[role="status"],[contenteditable="true"]';
  var nodes=document.body?document.body.querySelectorAll('*'):[],bottom=0,bodyTop=document.body?document.body.getBoundingClientRect().top:0;
  function hiddenByClosedDetails(el){
    var ancestor=el;
    while(ancestor&&ancestor!==document.body&&ancestor!==document.documentElement){
      if(ancestor.tagName==='DETAILS'&&!ancestor.hasAttribute('open')){
        var summary=null,children=ancestor.children;
        for(var k=0;k<children.length;k++){if(children[k].tagName==='SUMMARY'){summary=children[k];break}}
        if(!summary||(el!==summary&&!summary.contains(el)))return true;
      }
      ancestor=ancestor.parentElement;
    }
    return false;
  }
  function hiddenByAncestor(el){
    var ancestor=el;
    while(ancestor&&ancestor!==document.documentElement){
      if(ancestor.hidden||ancestor.hasAttribute('inert')||ancestor.getAttribute('aria-hidden')==='true')return true;
      var style=getComputedStyle(ancestor);
      if(style.display==='none'||style.visibility==='hidden'||Number(style.opacity)===0)return true;
      ancestor=ancestor.parentElement;
    }
    return false;
  }
  function insideBottomAnchoredFixed(el){
    var ancestor=el.parentElement;
    while(ancestor&&ancestor!==document.documentElement){
      var style=getComputedStyle(ancestor);
      if(style.position==='fixed'&&style.bottom!=='auto'&&style.top==='auto')return true;
      ancestor=ancestor.parentElement;
    }
    return false;
  }
  function clippedVisibleBottom(el,edge){
    var rect=el.getBoundingClientRect(),visibleTop=rect.top,visibleBottom=edge,ancestor=el.parentElement;
    while(ancestor&&ancestor!==document.documentElement){
      var style=getComputedStyle(ancestor),overflowX=style.overflowX,overflowY=style.overflowY;
      if(overflowX==='hidden'||overflowX==='clip'||overflowY==='hidden'||overflowY==='clip'){
        var ancestorRect=ancestor.getBoundingClientRect();
        visibleTop=Math.max(visibleTop,ancestorRect.top);
        visibleBottom=Math.min(visibleBottom,ancestorRect.bottom);
        if(visibleBottom<=visibleTop)return 0;
      }
      ancestor=ancestor.parentElement;
    }
    return visibleBottom;
  }
  for(var i=0;i<nodes.length;i++){
    var el=nodes[i],style=getComputedStyle(el),rect=el.getBoundingClientRect();
    if(hiddenByClosedDetails(el)||hiddenByAncestor(el))continue;
    if(style.display==='none'||style.visibility==='hidden'||Number(style.opacity)===0||rect.width<=0||rect.height<=0)continue;
    var edge=0;
    for(var j=0;j<el.childNodes.length;j++){
      var child=el.childNodes[j];
      if(child.nodeType===3&&String(child.textContent||'').trim()){
        try{var range=document.createRange();range.selectNodeContents(child);var textRect=range.getBoundingClientRect();if(textRect.width>0&&textRect.height>0)edge=Math.max(edge,textRect.bottom)}catch(error){}
      }
    }
    if(el.matches(meaningful))edge=Math.max(edge,rect.bottom);
    if(edge<=0)continue;
    // position:fixed 顶锚元素按真实底边计；底锚/双锚元素与底锚面板后代只计自身盒高，
    // 它们的 rect.bottom≈视口高，直接计入会让 iframe 高度自反馈追高。
    var bottomAnchored=style.position==='fixed'?!(style.top!=='auto'&&style.bottom==='auto'):insideBottomAnchoredFixed(el);
    if(bottomAnchored)edge=Math.min(edge,bodyTop+rect.height);
    var ownTailBudget=Math.min(24,Math.max(0,parseFloat(style.paddingBottom)||0)+Math.max(0,parseFloat(style.borderBottomWidth)||0));
    var ownTailGap=rect.bottom-edge;
    if(ownTailGap>=-1&&ownTailGap<=ownTailBudget+1)edge=Math.max(edge,rect.bottom);
    // iframe 后面可能紧跟本轮正文。最后一个可见块的外边距属于网页流中的"后继间距"，
    // 不能算进 iframe 自身高度，否则会在状态栏和正文之间制造一条空带。
    // 卡片自己的 padding / border 仍会由下方相邻外框测量保留。
    edge=clippedVisibleBottom(el,edge);
    if(edge<=0)continue;
    var parentEl=el.parentElement;
    while(parentEl&&parentEl!==document.body&&parentEl!==document.documentElement){
      var parentStyle=getComputedStyle(parentEl),parentRect=parentEl.getBoundingClientRect();
      if(parentStyle.display==='none'||parentStyle.visibility==='hidden')break;
      var parentTailBudget=Math.min(24,Math.max(0,parseFloat(parentStyle.paddingBottom)||0)+Math.max(0,parseFloat(parentStyle.borderBottomWidth)||0));
      var parentTailGap=parentRect.bottom-edge;
      if(parentTailGap>parentTailBudget+1)break;
      if(parentTailGap>=-1)edge=Math.max(edge,parentRect.bottom);
      parentEl=parentEl.parentElement;
    }
    bottom=Math.max(bottom,edge-bodyTop);
  }
  return bottom>0?Math.ceil(bottom+2):0;
}`;
