const $=s=>document.querySelector(s)
const auth=$('#auth'),editor=$('#editor'),dialog=$('dialog')
let signup=false,mine=false,editing
function el(parent,tag,text){
 const n=document.createElement(tag)
 n.textContent=text
 parent.append(n)
 return n
}
function button(parent,label,fn,light=false){
 const n=el(parent,'button',label)
 n.onclick=fn
 if(light)n.className='light'
}
async function api(path,data){
 const res=await fetch('/'+path,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})
 const result=await res.json()
 if(!res.ok)throw Error(result.error)
 return result
}
let busy=false
async function save(path,data={}){
 if(busy)return
 busy=true
 try{
  await api(path,data)
  if(['logout','create','edit'].includes(path))clearFilters()
  if(path==='create')mine=true
  dialog.close()
  auth.reset()
  if(path==='logout'){mine=false;if(signup)document.querySelector("#mode").click()}
  await render()
 }catch(e){alert(e.message)}finally{busy=false}
}
$('#mode').onclick=()=>{
 signup=!signup
 $('#auth h2').textContent=$('#auth button').textContent=signup?'회원가입':'로그인'
 $('#mode').textContent=signup?'로그인':'회원가입'
}
auth.onsubmit=e=>{
 e.preventDefault()
 save(signup?'register':'login',Object.fromEntries(new FormData(auth)))
}
function edit(r){
 editing=r?{id:r.id}:{nonce:Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')}
 $('#editor h2').textContent=r?'신고 수정':'새 고장 신고'
 for(const k of ['title','place','detail']) editor.elements[k].value=r?.[k]||''
 editor.elements.category.value=r?.category||'기타'
 dialog.showModal()
}
$('#close').onclick=()=>dialog.close()
editor.onsubmit=e=>{
 e.preventDefault()
 save(editing.id?'edit':'create',{...editing,...Object.fromEntries(new FormData(editor))})
}
let data={}
const q=$('#q'),cat=$('#cat'),statusFilter=$('#status')
function clearFilters(){q.value=cat.value=statusFilter.value=''}
$('#reset').onclick=()=>{clearFilters();draw()}
q.oninput=cat.onchange=statusFilter.onchange=draw
async function render(){
 data=await api('api')
 draw()
}
function draw(){
 const {user,reports,logs}=data
 auth.hidden=!!user
 $('#board').hidden=!user
 for(const s of ['#account','#stats','#actions','#list'])$(s).replaceChildren()
 const admin=user?.role==='admin'
 $('h1').textContent=admin?'시설 관리 대시보드':'교내 시설 고장 신고'
 $('#subtitle').textContent=admin?'접수된 신고를 검토하고 수리 결과를 기록하세요.':'불편한 곳을 신고하고 수리 과정을 확인하세요.'
 if(!user)return
 el($('#account'),'span',user.email+' ')
 button($('#account'),'로그아웃',()=>save('logout'),true)
 const scope=reports.filter(r=>!mine||r.uid===user.id)
 const rows=scope.filter(r=>(!cat.value||r.category===cat.value)&&(!statusFilter.value||r.state===statusFilter.value)&&
  (r.title+' '+r.place).toLowerCase().includes(q.value.trim().toLowerCase()))
 $('#heading').textContent=(mine?'내 신고':'신고 내역')+' · '+rows.length+'건'
 for(const s of ['접수 대기','수리 중','수리 완료']){
  const tile=el($('#stats'),'button',s)
  tile.dataset.s=s
  tile.setAttribute('aria-pressed',statusFilter.value===s)
  el(tile,'b',scope.filter(r=>r.state===s).length+'건')
  tile.onclick=()=>{statusFilter.value=statusFilter.value===s?'':s;draw()}
 }
 button($('#actions'),'새로고침',render,true)
 if(!admin){
  button($('#actions'),mine?'전체 보기':'내 신고',()=>{mine=!mine;draw()},true)
  button($('#actions'),'+ 신고하기',()=>edit())
 }
 if(!rows.length)el($('#list'),'p',scope.length?'검색 결과가 없습니다. 검색어나 필터를 변경해 주세요.':'아직 등록된 신고가 없습니다.')
 for(const r of rows){
  const d=el($('#list'),'details',''),summary=el(d,'summary','')
  const info=el(summary,'div','')
  el(info,'small',r.category+'  /  '+r.place)
  el(info,'strong',r.title)
  el(summary,'em',r.state).dataset.s=r.state
  el(d,'p',r.detail)
  el(d,'h3','처리 이력')
  for(const l of logs.filter(l=>l.rid===r.id)){
   const entry=el(d,'aside','')
   el(entry,'strong',l.before===l.after?'내용 수정':l.after)
   el(entry,'time',new Date(l.at.replace(' ','T')+'Z').toLocaleString('ko-KR'))
   if(l.note&&l.before!==l.after)el(entry,'div',l.note)
  }
  const id=r.id
  if(r.state==='접수 대기'){
   if(user.id===r.uid){
    button(d,'수정',()=>edit(r))
    button(d,'신고 취소',()=>confirm('신고를 취소할까요?')&&save('cancel',{id}),true)
   }
   if(admin){
    button(d,'수리 시작',()=>save('start',{id}))
    button(d,'반려',()=>reason('reject','반려 사유'),true)
   }
  }
  if(admin&&r.state==='수리 중')button(d,'수리 완료',()=>reason('finish','수리 결과'))
  function reason(path,label){
   const note=prompt(label+'를 입력하세요 (최대 500자)')
   if(note!==null)save(path,{id,note})
  }
 }
}
render().catch(e=>alert(e.message))


