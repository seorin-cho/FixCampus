import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from './server.js'
test('FixCampus API',async t=>{
 const {server,db}=build(':memory:','test-only')
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 t.after(()=>{server.close();db.close()})
 const base='http://127.0.0.1:'+server.address().port+'/'
 function client(){
  let cookie=''
  return async(path,data,status=200)=>{
   const r=await fetch(base+path,{method:data?'POST':'GET',headers:{cookie,'Content-Type':'application/json'},body:JSON.stringify(data)})
   cookie=r.headers.get('set-cookie')?.split(';')[0]||cookie
   assert.equal(r.status,status,path)
   return r.json()
  }
 }
 const a=client(),b=client(),m=client()
 const item={title:'누수',place:'301',detail:'천장',nonce:'one'},ref={id:1}
 await t.test('인증과 역할',async()=>{
  await a('create',item,401)
  for(const [call,email] of [[a,'a@a.kr'],[b,'b@a.kr'],[m,'admin@campus.local']]){
   await call(call===m?'login':'register',{email,password:'test-only',role:'admin'})
  }
  assert.equal((await a('api')).user.role,'student')
 })
 await t.test('필수 입력과 중복 등록',async()=>{
  await a('create',{...item,place:' '},400)
  await a('create',{...item,category:'invalid'},400)
  await a('create',item)
  assert.equal((await a('api')).reports[0].category,'기타')
  await a('create',item,409)
  assert.equal((await b('api')).reports.length,1)
 })
 await t.test('소유권과 수정',async()=>{
  await b('cancel',ref,403)
  await a('start',ref,403)
  await a('edit',{...item,...ref,place:'302',category:'수도'})
  assert.equal((await a('api')).reports[0].category,'수도')
  assert.equal((await a('api')).reports[0].place,'302')
 })
 await t.test('이력 실패 시 롤백',async()=>{
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON logs BEGIN SELECT RAISE(ABORT,'simulated'); END")
  await m('start',ref,500)
  db.exec('DROP TRIGGER fail')
  const snapshot=await a('api')
  assert.equal(snapshot.reports[0].state,'접수 대기')
  assert.equal(snapshot.logs.length,2)
 })
 await t.test('수리 시작, 완료, 중복 거절',async()=>{
  await m('finish',ref,409)
  await m('start',ref)
  await a('cancel',ref,409)
  await m('finish',{...ref,note:' '},400)
  await m('finish',{...ref,note:'배관 교체'})
  await m('finish',ref,409)
  assert.equal((await a('api')).logs.at(-1).note,'배관 교체')
 })
 await t.test('취소와 반려',async()=>{
  for(const id of [2,3])await a('create',{...item,nonce:String(id)})
  await a('cancel',{id:2})
  await m('start',{id:2},409)
  await m('reject',{id:3,note:' '},400)
  await m('reject',{id:3,note:'중복 신고'})
  await m('start',{id:3},409)
 })
})
