import {createServer} from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {randomBytes,scryptSync,timingSafeEqual} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
const token=()=>randomBytes(32).toString('hex')
function check(ok,msg='입력값을 확인하세요.',code=400){
 if(!ok) throw Object.assign(new Error(msg),{code})
}
export function build(path='campus.sqlite',admin=process.env.ADMIN_PASSWORD){
 const db=new DatabaseSync(path)
 db.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;
 CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE,salt TEXT,hash BLOB,role TEXT);
 CREATE TABLE IF NOT EXISTS sessions(key TEXT PRIMARY KEY,uid INTEGER REFERENCES users,expires INTEGER);
 CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY,uid INTEGER REFERENCES users,title TEXT,place TEXT,detail TEXT,state TEXT DEFAULT '접수 대기',nonce TEXT,UNIQUE(uid,nonce));
 CREATE TABLE IF NOT EXISTS logs(id INTEGER PRIMARY KEY,rid INTEGER REFERENCES reports,actor INTEGER REFERENCES users,before TEXT,after TEXT,note TEXT,at TEXT DEFAULT CURRENT_TIMESTAMP);`)
 if(!db.prepare('PRAGMA table_info(reports)').all().some(c=>c.name==='category')){
  db.exec("ALTER TABLE reports ADD COLUMN category TEXT NOT NULL DEFAULT '기타'")
 }
 const one=(sql,...args)=>db.prepare(sql).get(...args)
 const run=(sql,...args)=>db.prepare(sql).run(...args)
 function add(email,password,role){
  const salt=token()
  check(password.length>=8 && password.length<=128,'비밀번호는 8~128자로 입력하세요.')
  check(run('INSERT OR IGNORE INTO users(email,salt,hash,role) VALUES(?,?,?,?)',email,salt,scryptSync(password,salt,64),role).changes,'이미 등록된 이메일입니다.',409)
 }
 if(!one("SELECT id FROM users WHERE role='admin'")){
  check(admin,'첫 실행에는 ADMIN_PASSWORD가 필요합니다.')
  add('admin@campus.local',admin,'admin')
 }
 const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  function send(data,status=200){
   res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'})
   res.end(JSON.stringify(data))
  }
  try{
   const url=req.url
   if(['/', '/app.js','/style.css'].includes(url)){
    res.setHeader('Content-Type',({'/':'text/html','/app.js':'text/javascript','/style.css':'text/css'})[url]+'; charset=utf-8')
    return res.end(readFileSync(new URL('./public'+(url==='/'?'/index.html':url),import.meta.url)))
   }
   const key=req.headers.cookie?.match(/(?:^|; *)sid=([a-f0-9]+)/)?.[1]||''
   if(req.method==='GET' && url==='/api'){
    const user=one('SELECT id,email,role FROM users JOIN sessions ON uid=id WHERE key=? AND expires>?',key,Date.now())
    return send(user?{user,reports:db.prepare('SELECT id,uid,title,place,detail,category,state FROM reports ORDER BY id DESC').all(),logs:db.prepare('SELECT * FROM logs ORDER BY id').all()}:{})
   }
   check(req.method==='POST' && req.headers['content-type']==='application/json','잘못된 요청',400)
   let raw=''
   req.setEncoding('utf8')
   for await(const chunk of req){raw+=chunk;check(raw.length<=12000)}
   const b=JSON.parse(raw)
   check(b && typeof b==='object')
   function field(k,max=100){
    const s=b[k]?.trim?.()
    check(s && s.length<=max,k+' 항목은 1~'+max+'자로 입력하세요.')
    return s
   }
   if(['/login','/register'].includes(url)){
    const email=field('email').toLowerCase(),p=b.password
    check(/^\S+@\S+\.\S+$/.test(email)&&typeof p==='string'&&p.length<=128)
    if(url==='/register') add(email,p,'student')
    const u=one('SELECT * FROM users WHERE email=?',email)
    check(u && timingSafeEqual(u.hash,scryptSync(p,u.salt,64)),'이메일 또는 비밀번호를 확인하세요.',401)
    const sid=token()
    run('DELETE FROM sessions WHERE expires<=? OR key=?',Date.now(),key)
    run('INSERT INTO sessions VALUES(?,?,?)',sid,u.id,Date.now()+28800000)
    res.setHeader('Set-Cookie','sid='+sid+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800'+(process.env.HTTPS_ONLY?' ; Secure':''))
    return send({})
   }
   if(url==='/logout'){run('DELETE FROM sessions WHERE key=?',key);return send({})}
   db.exec('BEGIN IMMEDIATE')
   try{
    const u=one('SELECT id,role FROM users JOIN sessions ON uid=id WHERE key=? AND expires>?',key,Date.now())
    check(u,'로그인이 필요합니다.',401)
    let id=b.id,before=null,state='접수 대기',note=''
    const values=(fallback='기타')=>{
     const category=b.category??fallback
     check(['전기','냉난방','수도','가구','기타'].includes(category),'고장 분류를 확인하세요.')
     return [field('title',80),field('place',80),field('detail',1500),category]
    }
    if(url==='/create'){
     check(u.role==='student','학생만 신고할 수 있습니다.',403)
     const r=run('INSERT OR IGNORE INTO reports(uid,title,place,detail,category,nonce) VALUES(?,?,?,?,?,?)',u.id,...values(),field('nonce'))
     check(r.changes,'이미 접수된 요청입니다.',409)
     id=r.lastInsertRowid
    }else{
     check(Number.isSafeInteger(id))
     const r=one('SELECT * FROM reports WHERE id=?',id)
     check(r,'신고를 찾을 수 없습니다.',404)
     before=r.state
     if(['/edit','/cancel'].includes(url)){
      check(r.uid===u.id,'본인 신고만 변경할 수 있습니다.',403)
      check(before===state,'접수 대기 중에만 변경할 수 있습니다.',409)
      if(url==='/edit'){
       run('UPDATE reports SET title=?,place=?,detail=?,category=? WHERE id=?',...values(r.category),id)
       note='내용 수정'
      }else state='취소'
     }else{
      check(u.role==='admin','관리자 권한이 필요합니다.',403)
      check(['/start','/finish','/reject'].includes(url))
      check(before===(url==='/finish'?'수리 중':'접수 대기'),'현재 상태에서 처리할 수 없습니다.',409)
      state={'/start':'수리 중','/finish':'수리 완료','/reject':'반려'}[url]
      if(url!=='/start') note=field('note',500)
     }
     run('UPDATE reports SET state=? WHERE id=?',state,id)
    }
    run('INSERT INTO logs(rid,actor,before,after,note) VALUES(?,?,?,?,?)',id,u.id,before,state,note)
    db.exec('COMMIT')
    send({id})
   }catch(e){db.exec('ROLLBACK');throw e}
  }catch(e){
   if(e instanceof SyntaxError)return send({error:'잘못된 JSON'},400)
   if(typeof e.code==='number')return send({error:e.message},e.code)
   console.error(e.message);send({error:'저장 실패. 다시 시도하세요.'},500)
  }
 })
 return {server,db}
}
if([process.argv[1],process.env.pm_exec_path].includes(fileURLToPath(import.meta.url))){
 const {server}=build()
 const host=process.env.HOST||'127.0.0.1'
 let port=Number(process.env.PORT||3001)
 server.on('error',e=>{
  if(e.code==='EADDRINUSE' && !process.env.PORT && port<3021){
   port++
   server.listen(port,host)
  }else throw e
 })
 server.on('listening',()=>console.log('FixCampus  |  Open http://'+host+':'+server.address().port))
 server.listen(port,host)
}

