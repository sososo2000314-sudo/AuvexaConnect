const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const rand=n=>crypto.getRandomValues(new Uint8Array(n));
async function digest(s){return b64(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))}
async function passwordHash(password,salt){const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);return b64(await crypto.subtle.deriveBits({name:'PBKDF2',salt:new TextEncoder().encode(salt),iterations:180000,hash:'SHA-256'},key,256))}
async function auth(req,env){const t=(req.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');if(!t)return null;const h=await digest(t);const row=await env.DB.prepare('SELECT users.id,users.username FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.token_hash=? AND sessions.expires_at>?').bind(h,Date.now()).first();return row||null}
function id(){return crypto.randomUUID()}
async function issue(user,env){const token=b64(rand(32));await env.DB.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').bind(await digest(token),user.id,Date.now()+30*86400000).run();return token}
async function handle(req,env){const url=new URL(req.url),p=url.pathname;
if(p.startsWith('/api/')){
 if(!env.DB||!env.MEDIA)return json({error:'CloudflareのD1またはR2が未設定です'},503);
 try{
 if(p==='/api/health')return json({ok:true});
 if(p==='/api/auth/signup'&&req.method==='POST'){const x=await req.json(),u=String(x.username||'').trim(),pw=String(x.password||'');if(!/^[\p{L}\p{N}_-]{3,24}$/u.test(u))return json({error:'ユーザー名は3〜24文字で入力してください'},400);if(pw.length<8||pw.length>128)return json({error:'パスワードは8〜128文字にしてください'},400);const salt=b64(rand(16)),uid=id();try{await env.DB.prepare('INSERT INTO users(id,username,password_hash,salt) VALUES(?,?,?,?)').bind(uid,u,await passwordHash(pw,salt),salt).run()}catch{return json({error:'そのユーザー名は既に使われています'},409)}const user={id:uid,username:u};return json({token:await issue(user,env),user},201)}
 if(p==='/api/auth/login'&&req.method==='POST'){const x=await req.json(),u=String(x.username||'').trim();const row=await env.DB.prepare('SELECT * FROM users WHERE username=?').bind(u).first();if(!row||await passwordHash(String(x.password||''),row.salt)!==row.password_hash)return json({error:'ユーザー名またはパスワードが違います'},401);const user={id:row.id,username:row.username};return json({token:await issue(user,env),user})}
 const me=await auth(req,env);
 if(p==='/api/me'&&req.method==='GET')return me?json({user:me}):json({error:'ログインしてください'},401);
 if(p==='/api/auth/logout'&&req.method==='POST'){if(me){const t=(req.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await digest(t)).run()}return json({ok:true})}
 if(p==='/api/feed'&&req.method==='GET'){const rows=await env.DB.prepare('SELECT posts.id,posts.body,posts.video_key,posts.created_at,users.username FROM posts JOIN users ON users.id=posts.user_id ORDER BY posts.created_at DESC LIMIT 50').all();return json({posts:rows.results.map(r=>({...r,video_url:r.video_key?'/media/'+encodeURIComponent(r.id):null}))})}
 if(p==='/api/posts'&&req.method==='POST'){if(!me)return json({error:'投稿するにはログインしてください'},401);const form=await req.formData(),file=form.get('video'),body=String(form.get('body')||'').slice(0,2000);if(!(file instanceof File)||!file.size)return json({error:'動画ファイルを選択してください'},400);if(file.size>100*1024*1024)return json({error:'動画は100MB以下にしてください'},413);if(!file.type.startsWith('video/'))return json({error:'動画ファイルを選択してください'},400);const postId=id(),key='videos/'+postId;await env.MEDIA.put(key,file.stream(),{httpMetadata:{contentType:file.type}});try{await env.DB.prepare('INSERT INTO posts(id,user_id,body,video_key,video_type) VALUES(?,?,?,?,?)').bind(postId,me.id,body,key,file.type).run()}catch(e){await env.MEDIA.delete(key);throw e}return json({ok:true,id:postId},201)}
 if(p.startsWith('/api/'))return json({error:'見つかりません'},404);
 }catch(e){return json({error:'サーバー処理に失敗しました。設定とデータベースを確認してください。'},500)}
}
if(p.startsWith('/media/')){if(!env.MEDIA||!env.DB)return new Response('Storage not configured',{status:503});const postId=decodeURIComponent(p.slice(7));const row=await env.DB.prepare('SELECT video_key,video_type FROM posts WHERE id=?').bind(postId).first();if(!row)return new Response('Not found',{status:404});const obj=await env.MEDIA.get(row.video_key);if(!obj)return new Response('Not found',{status:404});const h=new Headers();h.set('content-type',row.video_type||'application/octet-stream');h.set('accept-ranges','bytes');return new Response(obj.body,{headers:h})}
if(env.ASSETS)return env.ASSETS.fetch(req);return new Response('AuvexaConnect',{headers:{'content-type':'text/plain'}})}
export default {fetch:handle};