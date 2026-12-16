import {build} from './server.js'
import {randomBytes,scryptSync,timingSafeEqual} from 'node:crypto'

const password=process.env.DEMO_PASSWORD
if(!password || password.length<12 || password.length>128)throw Error('DEMO_PASSWORD 12~128자 필요')
const {db}=build()
const email='demo.student@campus.local'
const rows=[
 ['기타','학생회관 1층','출입문이 닫히지 않아요','자동문이 열린 상태로 멈췄습니다.','취소'],
 ['전기','본관 2층','복도 조명 점멸','계단 옆 조명이 깜박입니다.','반려','같은 위치의 신고가 접수되어 기존 건으로 처리합니다.'],
 ['가구','인문관 203호','책상 다리 흔들림','창가 세 번째 책상이 흔들립니다.','수리 완료','고정 나사를 교체하고 수평을 확인했습니다.'],
 ['수도','체육관 1층','세면대 누수','왼쪽 세면대 밑에 물이 고입니다.','수리 완료','배수관 연결부 패킹을 교체했습니다.'],
 ['냉난방','정보관 302호','난방기에서 소음 발생','난방을 켜면 금속이 부딪히는 소리가 납니다.','수리 중'],
 ['전기','중앙도서관 3층','열람실 콘센트 전원 불량','열람실 B구역 12번 좌석의 콘센트가 작동하지 않습니다.','접수 대기'],
 ['수도','공학관 301호','창가 쪽 천장 누수','천장에서 물이 떨어져 창가 바닥이 젖어 있습니다.','접수 대기']
]
db.exec('BEGIN IMMEDIATE')
try{
 const admin=db.prepare("SELECT id FROM users WHERE role='admin'").get().id
 const salt=randomBytes(32).toString('hex')
 db.prepare("INSERT OR IGNORE INTO users(email,salt,hash,role) VALUES(?,?,?,'student')").run(email,salt,scryptSync(password,salt,64))
 const u=db.prepare('SELECT * FROM users WHERE email=?').get(email)
 if(u.role!=='student'||!timingSafeEqual(u.hash,scryptSync(password,u.salt,64)))throw Error('기존 계정 보호를 위해 중단합니다.')
 let added=0
 for(const [i,[category,place,title,detail,state,note]] of rows.entries()){
  const record=db.prepare('INSERT OR IGNORE INTO reports(uid,category,place,title,detail,state,nonce) VALUES(?,?,?,?,?,?,?)').run(u.id,category,place,'[시연] '+title,detail,state,'demo-v1-'+i)
  if(!record.changes)continue
  added++
  const path=['접수 대기']
  if(['수리 중','수리 완료'].includes(state))path.push('수리 중')
  if(state!==path.at(-1))path.push(state)
  path.forEach((after,j)=>{
   const at=new Date(Date.now()-((7-i)*180-j*45)*60000).toISOString().slice(0,19).replace('T',' ')
   db.prepare('INSERT INTO logs(rid,actor,before,after,note,at) VALUES(?,?,?,?,?,?)').run(record.lastInsertRowid,!j||after==='취소'?u.id:admin,path[j-1]??null,after,j===path.length-1?note||'':'',at)
  })
 }
 db.exec('COMMIT')
 console.log('Added',added)
}catch(e){db.exec('ROLLBACK');throw e}finally{db.close()}
