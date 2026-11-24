
const $ = id => document.getElementById(id);
let mode = "login", currentUser = null, adminUnlocked = false, currentAdminPassword = "";
const titles = {home:"ホーム",posts:"投稿",theater:"劇場",boards:"板",mypage:"マイページ",messages:"メッセージ",directory:"ユーザー検索",classroom:"オンライン教室",requests:"機能リクエスト",notifications:"通知センター",settings:"設定",phone:"Connect Plus 電話",calendar:"予定表",vault:"クラウド保管庫",admin:"管理者パネル",safety:"安全情報"};
function message(text, ok=false){$("auth-message").textContent=text||"";$("auth-message").style.color=ok?"#7ee7c1":"#ff9da8";}
async function api(path, options={}) {
  if(!navigator.onLine && options.method === "POST" && path === "/api/data"){
    const queue = JSON.parse(localStorage.getItem("auvexa_offline_queue") || "[]");
    queue.push({path, options, queuedAt:new Date().toISOString()});
    localStorage.setItem("auvexa_offline_queue", JSON.stringify(queue));
    return {ok:true, queued:true};
  }
  const cacheKey = "auvexa_cache:" + path;
  if(!navigator.onLine && (!options.method || options.method === "GET")){
    const cached = localStorage.getItem(cacheKey);
    if(cached) return JSON.parse(cached);
    throw new Error("オフラインです。事前に読み込んだデータは表示できますが、このデータは保存されていません。");
  }
  const response=await fetch(path,{credentials:"same-origin",headers:{"content-type":"application/json",...(options.headers||{})},...options});
  const data=await response.json().catch(()=>({}));
  if((!options.method || options.method === "GET") && response.ok) localStorage.setItem(cacheKey, JSON.stringify(data));
  if(!response.ok) throw new Error(data.error||"通信に失敗しました。");
  return data;
}
document.querySelectorAll(".tab").forEach(b=>b.addEventListener("click",()=>{
  mode=b.dataset.mode;document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("active",x===b));
  $("display-wrap").classList.toggle("hidden",mode!=="register");$("auth-submit").textContent=mode==="login"?"ログイン":"アカウントを作成";message("");
}));
$("auth-form").addEventListener("submit",async e=>{
  e.preventDefault();$("auth-submit").disabled=true;message("確認しています…",true);
  const body={username:$("username").value.trim(),password:$("password").value,displayName:$("display-name").value.trim()||$("username").value.trim(),language:"ja"};
  try{const r=await api(mode==="login"?"/api/login":"/api/register",{method:"POST",body:JSON.stringify(body)});currentUser=r.user;await enterApp();}
  catch(err){message(err.message);}finally{$("auth-submit").disabled=false;}
});
async function enterApp(){
  $("auth").classList.add("hidden");$("dashboard").classList.remove("hidden");$("welcome-name").textContent=currentUser.displayName||currentUser.username;
  await showFeature("home");updateNetwork();
}
async function refreshSession(){try{const r=await api("/api/me");if(r.user){currentUser=r.user;await enterApp();}}catch{}}
$("logout").addEventListener("click",async()=>{await api("/api/logout",{method:"POST",body:"{}"}).catch(()=>{});currentUser=null;adminUnlocked=false;$("dashboard").classList.add("hidden");$("auth").classList.remove("hidden");});
document.querySelectorAll("[data-feature]").forEach(b=>b.addEventListener("click",()=>showFeature(b.dataset.feature)));
$("panel-close").addEventListener("click",()=>$("feature-panel").classList.add("hidden"));
function esc(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function formArea(placeholder,button="保存"){return `<form id="generic-form" class="post-form"><textarea id="generic-text" maxlength="4000" placeholder="${esc(placeholder)}" required></textarea><button class="primary" type="submit">${button}</button></form><div id="generic-list"></div>`;}
async function showFeature(feature){
  $("feature-panel").classList.remove("hidden");$("panel-title").textContent=titles[feature]||"AuvexaConnect";const p=$("panel-content");
  if(feature==="home"||feature==="posts"){p.innerHTML=(feature==="posts"?formArea("今なにをしている？","投稿する"):"<p class='muted'>みんなの新着投稿</p><div id='generic-list'></div>");if(feature==="posts")bindCreate("post");await loadList("post","public");}
  else if(feature==="boards"){p.innerHTML=formArea("掲示板に新しいトピックを投稿","トピックを作成");bindCreate("board");await loadList("board","public");}
  else if(feature==="messages"){p.innerHTML=`<label>送信先ユーザー名<input id="to-user" placeholder="ユーザー名"></label>${formArea("メッセージを入力","送信")}`;bindCreate("message",()=>({to:$("to-user").value.trim()}));await loadList("message","mine");}
  else if(feature==="directory"){p.innerHTML=`<label>ユーザーを検索<input id="directory-query" placeholder="名前またはユーザー名"></label><button id="directory-search" class="primary">検索</button><div id="directory-results"></div>`;$("directory-search").onclick=async()=>{try{const r=await api("/api/directory?q="+encodeURIComponent($("directory-query").value));$("directory-results").innerHTML=r.users.map(u=>`<article class="post-item"><b>${esc(u.displayName)}</b> <span class="muted">@${esc(u.username)}</span></article>`).join("")||"見つかりませんでした。";}catch(e){alert(e.message);}};}
  else if(feature==="theater"){p.innerHTML=`<p>劇場ルームを作成して、参加者と上映会の予定を共有できます。</p>${formArea("劇場名・上映内容・開始予定などを入力","劇場を作成")}`;bindCreate("theater");await loadList("theater","public");}
  else if(feature==="classroom"){p.innerHTML=`<p>授業の案内、教材、宿題、質問、出席メモを共有できます。</p>${formArea("授業名・内容・教材や宿題の案内","授業を作成")}`;bindCreate("classroom");await loadList("classroom","public");}
  else if(feature==="requests"){p.innerHTML=formArea("追加してほしい機能を提案してください","リクエスト送信");bindCreate("request");await loadList("request","public");}
  else if(feature==="notifications"){p.innerHTML="<div id='generic-list'></div>";await loadList("notification","mine");}
  else if(feature==="calendar"){p.innerHTML=formArea("予定の日時・タイトル・内容を入力","予定を保存");bindCreate("calendar");await loadList("calendar","mine");}
  else if(feature==="vault"){p.innerHTML=`<p>テキストメモを保存できます。写真・動画などの大容量ファイル保存にはCloudflare R2等の接続設定が必要です。</p>${formArea("保管するメモ・ファイルの説明","メモを保存")}`;bindCreate("vault");await loadList("vault","mine");}
  else if(feature==="phone"){p.innerHTML=`<div class="phone-card"><h3>Connect Plus</h3><p id="phone-status" class="muted"></p><div class="dialpad">${["1","2","3","4","5","6","7","8","9","*","0","#"].map(n=>`<button class="dial-key" data-digit="${n}">${n}</button>`).join("")}</div><input id="dial-number" placeholder="000-0000-0000" maxlength="13"><button id="call-button" class="primary">発信</button><p class="muted">アプリ専用番号・Connect Plusユーザー間の通話を想定しています。実通話には通話サーバー・通知サービスの接続が必要です。</p></div>`;const input=$("dial-number");document.querySelectorAll("[data-digit]").forEach(b=>b.onclick=()=>input.value+=b.dataset.digit);$("phone-status").textContent=navigator.onLine?"オンライン：通話接続の設定待ち":"電波がありません。オフラインのため通話できません。";$("call-button").onclick=()=>alert(navigator.onLine?"通話サーバーが未接続のため、現在は発信できません。":"電波がありません。オフラインのため通話できません。");}
  else if(feature==="safety"){p.innerHTML="<h3>安全ニュース・安全ラジオ</h3><p>この画面は公的機関の情報源を接続するための場所です。現在は外部防災情報フィード未接続です。緊急時は自治体・気象庁・消防などの公式情報を確認してください。</p>";}
  else if(feature==="settings"){p.innerHTML=`<h3>設定</h3><p>表示テーマ・言語・通知・プライバシーの設定項目です。</p><button id="admin-entry" class="ghost">共同開発・管理者パネル</button><div id="admin-login"></div>`;$("admin-entry").onclick=()=>{$("admin-login").innerHTML=`<label>管理者パスワード<input id="admin-password" type="password"></label><button id="admin-unlock" class="primary">認証</button>`;$("admin-unlock").onclick=async()=>{try{currentAdminPassword=$("admin-password").value;await api("/api/admin/verify",{method:"POST",body:JSON.stringify({password:currentAdminPassword})});adminUnlocked=true;showFeature("admin");}catch(e){alert(e.message);}};};}
  else if(feature==="admin"){if(!adminUnlocked){p.textContent="管理者認証が必要です。";return;}p.innerHTML=`<h3>管理者パネル</h3><p>メンテナンスモードを切り替えます。</p><label>利用者向けメッセージ<input id="maintenance-message" value="ただいまメンテナンス中です。ご不便をおかけします。"></label><button id="maintenance-on" class="primary">メンテナンス開始</button><button id="maintenance-off" class="ghost">メンテナンス解除</button>`;const set=async enabled=>{try{await api("/api/admin/maintenance",{method:"POST",body:JSON.stringify({enabled,message:$("maintenance-message").value,password:currentAdminPassword})});alert("設定を保存しました。");}catch(e){alert(e.message);}};$("maintenance-on").onclick=()=>set(true);$("maintenance-off").onclick=()=>set(false);}
  else if(feature==="mypage"){p.innerHTML=`<div class="profile-row"><img class="profile-avatar" src="/アイコン/AuvexaConnectアイコン.png" alt=""><div><b>${esc(currentUser.displayName||currentUser.username)}</b><p class="muted">@${esc(currentUser.username)}</p></div></div><label>表示名<input id="profile-name" value="${esc(currentUser.displayName||"")}" maxlength="40"></label><button id="save-profile" class="primary">プロフィールを保存</button><p id="profile-message" class="muted"></p><h3>便利機能</h3><div class="quick-links">${[["世界交流マップ","directory"],["オンライン教室","classroom"],["機能リクエスト","requests"],["通知センター","notifications"],["設定","settings"],["Connect Plus 電話","phone"],["予定表","calendar"],["クラウド保管庫","vault"],["安全情報","safety"]].map(([n,f])=>`<button class="ghost" data-open="${f}">${n}</button>`).join("")}</div>`;$("save-profile").onclick=async()=>{try{const name=$("profile-name").value.trim();await api("/api/profile",{method:"PATCH",body:JSON.stringify({displayName:name,language:"ja"})});currentUser.displayName=name;$("welcome-name").textContent=name;$("profile-message").textContent="保存しました。";}catch(e){$("profile-message").textContent=e.message;}};document.querySelectorAll("[data-open]").forEach(b=>b.onclick=()=>showFeature(b.dataset.open));}
  $("feature-panel").scrollIntoView({behavior:"smooth",block:"nearest"});
}
function bindCreate(type,extra=()=>({})){
  const f=$("generic-form");if(!f)return;
  f.onsubmit=async e=>{e.preventDefault();const text=$("generic-text").value.trim();if(!text)return;try{await api("/api/data",{method:"POST",body:JSON.stringify({type,data:{content:text,...extra(),author:currentUser.displayName,createdAt:new Date().toISOString()}})});$("generic-text").value="";await loadList(type,type==="message"||type==="calendar"||type==="vault"?"mine":"public");}catch(err){alert(err.message);}};
}
async function loadList(type,scope="mine"){
  const list=$("generic-list");if(!list)return;
  try{const r=await api(`/api/data?type=${encodeURIComponent(type)}&scope=${scope}&limit=60`);list.innerHTML=r.items.length?r.items.map(item=>`<article class="post-item"><div>${esc(item.data.content||JSON.stringify(item.data))}</div><p class="muted">${esc(item.data.author||"ユーザー")} · ${esc(new Date(item.updatedAt).toLocaleString("ja-JP"))}</p></article>`).join(""):"<p class='muted'>まだデータはありません。</p>";}
  catch(e){list.textContent=e.message;}
}
function updateClock(){$("clock").textContent=new Date().toLocaleTimeString("ja-JP",{hour:"2-digit",minute:"2-digit"});}
function updateNetwork(){$("network-status").textContent=navigator.onLine?"オンライン":"オフライン";$("network-status").classList.toggle("offline",!navigator.onLine);}
window.addEventListener("online",async()=>{updateNetwork();await flushOfflineQueue();});
window.addEventListener("offline",updateNetwork);
async function flushOfflineQueue(){
  const queue=JSON.parse(localStorage.getItem("auvexa_offline_queue")||"[]");
  if(!queue.length)return;
  const remaining=[];
  for(const item of queue){try{await fetch(item.path,{...item.options,credentials:"same-origin",headers:{"content-type":"application/json"}}).then(async r=>{if(!r.ok)throw new Error("sync failed");});}catch{remaining.push(item);}}
  localStorage.setItem("auvexa_offline_queue",JSON.stringify(remaining));
}
setInterval(updateClock,1000);updateClock();updateNetwork();
if("serviceWorker"in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("/sw.js").catch(()=>{}));
refreshSession();
