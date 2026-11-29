'use strict';
const $ = s => document.querySelector(s);
const categories = [
 '식비','카페·간식','생활용품','고정비','의료비','기타',
 '건강','교통/차량','사회생활','패션/미용','대출이자','소멸성 보험',
 '문화생활','통신','개인용돈','공과금','경조사','선물'
];
const paymentMethods = ['체크카드','신용카드','현금','통장'];
const types = {expense:'지출',income:'수입',transfer:'이체'};
const personLabel = person => state?.names?.[person] || person;
const personOptions = (people, selected) => people.map(person =>
 '<option value="'+esc(person)+'"'+(person===selected?' selected':'')+'>'+esc(personLabel(person))+'</option>'
).join('');
const incomeCategories = ['수입','급여','부수입','이자·배당','기타 수입'];
const transferCategories = ['이체'];
const supportsRepeat = type => type==='expense'||type==='income';
const categoriesFor = type => ({income:incomeCategories,transfer:transferCategories}[type] ?? categories);
const categoryFor = (type, category) => {
 const allowed=categoriesFor(type);
 return allowed.includes(category)?category:allowed[0];
};
const defaultBudget = categories.map(() => 0);
const esc = v => String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const won = v => v.toLocaleString('ko-KR')+'원';
const formatAmount = digits => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
function formatAmountInput(input){
 const value=input.value;
 if(!/^[\d,\s]*$/.test(value))return;
 const beforeCaret=value.slice(0,input.selectionStart??value.length).replace(/\D/g,'').length;
 const formatted=formatAmount(value.replace(/\D/g,''));
 if(value===formatted)return;
 input.value=formatted;
 let index=0, digits=0;
 while(digits<beforeCaret&&index<formatted.length){
  if(formatted[index]!==',')digits++;
  index++;
 }
 input.setSelectionRange(index,index);
}
const dates = (date=new Date())=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
const makeDate = (y,m,d)=>new Date(Date.UTC(y,m,d));
const iso = d=>d.toISOString().slice(0,10);
// Korean calendar notices for the period years supported by this release.
const payrollHolidays = new Set([
 '2025-01-27','2025-01-28','2025-01-29','2025-01-30','2025-03-03','2025-05-06','2025-06-03','2025-10-05','2025-10-06','2025-10-07','2025-10-08',
 '2026-02-16','2026-02-17','2026-02-18','2026-03-02','2026-06-03','2026-05-24','2026-05-25','2026-08-17','2026-09-24','2026-09-25','2026-09-26','2026-10-05',
 '2027-02-06','2027-02-07','2027-02-08','2027-02-09','2027-05-03','2027-05-13','2027-07-19','2027-08-16','2027-09-14','2027-09-15','2027-09-16','2027-10-04','2027-10-11','2027-12-27',
 '2028-01-26','2028-01-27','2028-01-28','2028-04-12','2028-05-02','2028-10-02','2028-10-03','2028-10-04','2028-10-05'
]);
const fixedHolidays = new Set(['01-01','03-01','05-05','06-06','08-15','10-03','10-09','12-25']);
const weekdays = ['일','월','화','수','목','금','토'];
function periodStart(year,month){
 const date=makeDate(year,month,17);
 while(true){
  const day=iso(date), monthDay=day.slice(5);
  const restoredHoliday=date.getUTCFullYear()>=2026&&monthDay==='07-17';
  if(date.getUTCDay()!==0&&date.getUTCDay()!==6&&!fixedHolidays.has(monthDay)&&!restoredHoliday&&!payrollHolidays.has(day))return date;
  date.setUTCDate(date.getUTCDate()-1);
 }
}
function periodFor(day){
 const [year,month]=day.split('-').map(Number);
 const start=periodStart(year,month-1);
 return day>=iso(start)?start:periodStart(year,month-2);
}
function periodDateLabel(date,includeYear){
 const value=iso(date);
 return (includeYear?value:value.slice(5)).replaceAll('-','.')+' ('+weekdays[date.getUTCDay()]+')';
}
const today = dates();
const anchor = periodFor(today);

let cursor= anchor, tab='ledger', view='일일', selectedDay='', person='전체', query='', editing=null, budgetMode=false, photo=null, timer, sharedLedger, state;
const key = ()=>iso(cursor).slice(0,7);
const budgetLimits = () => {
 const saved = state.budgets[key()] ?? defaultBudget;
 return categories.map((_, index) => saved[index] ?? 0);
};
function end(){
 const date=periodStart(cursor.getUTCFullYear(),cursor.getUTCMonth()+1);
 date.setUTCDate(date.getUTCDate()-1);
 return date;
}
const rows = ()=>state.records.filter(r=>r.date>=iso(cursor)&&r.date<=iso(end())).sort((a,b)=>b.date.localeCompare(a.date));
const sum = (rs,type)=>rs.filter(r=>r.type===type).reduce((n,r)=>n+r.amount,0);
function notify(message){$('#toast').textContent=message;clearTimeout(timer);timer=setTimeout(()=>$('#toast').textContent='',3000);}
function persist(next, previous=state){
 return sharedLedger.save(previous,next);
}
function img(r,cls){
 if(r.photo?.startsWith('data:image/jpeg;base64,'))return '<img class="'+cls+'" src="'+esc(r.photo)+'" alt="첨부 사진">';
 return r.sample?'<span class="'+cls+' sample" role="img" aria-label="예시 카페 사진"></span>':'';
}
function dayLabel(date){return new Intl.DateTimeFormat('ko-KR',{month:'long',day:'numeric',weekday:'short',timeZone:'UTC'}).format(new Date(date+'T00:00:00Z'));}
function list(rs){
 let last='';
 return rs.map(r=>{
  const heading=last===r.date?'':'<button type="button" class="day day-add" data-record-date="'+esc(r.date)+'" aria-label="'+esc(r.date+' 기록 추가')+'">'+esc(dayLabel(r.date))+' <span aria-hidden="true">＋</span></button>';
  last=r.date;
  const payerClass=r.person==='아내'?' person-first':r.person==='남편'?' person-second':'';
  return heading+'<button class="row transaction-row'+payerClass+'" data-id="'+esc(r.id)+'">'+img(r,'thumb')+'<span class="tx"><strong>'+esc(r.title)+'</strong><small>'+[personLabel(r.person),categoryFor(r.type,r.category),r.account,r.source,r.repeat?'매월 반복':''].filter(Boolean).map(esc).join(' · ')+'</small></span><strong class="amount '+r.type+'">'+({expense:'−',income:'+',transfer:''}[r.type])+won(r.amount)+'</strong></button>';
 }).join('')||'<p class="empty">이 기간에 해당하는 기록이 없어요.</p>';
}
function summary(rs){
 const income=sum(rs,'income'), expense=sum(rs,'expense');
 return '<div class="summary">'+[['수입',income],['지출',expense],['수지',income-expense]].map(([label,n])=>'<div class="metric"><span>'+label+'</span><strong>'+won(n)+'</strong></div>').join('')+'</div>';
}
const bar = (used,limit)=>'<div class="bar" aria-hidden="true"><span class="'+(used>limit?'over':'')+'" style="width:'+Math.min(100,limit?used/limit*100:used?100:0)+'%"></span></div>';
const remaining = (used,limit)=>limit-used<0?won(used-limit)+' 초과':won(limit-used)+' 남음';
function budget(rs){
 const limits=budgetLimits();
 const total=limits.reduce((a,b)=>a+b,0), used=sum(rs,'expense');
 const items=categories.map((name,i)=>({
  name, limit:limits[i], spent:sum(rs.filter(r=>r.category===name),'expense')
 }));
 const active=items.filter(item=>item.limit||item.spent);
 const headline=total?remaining(used,total):'설정된 예산 없음';
 const overview='<div class="budget-total"><strong class="'+(total&&used>total?'over':'')+'">'+headline+'</strong><small>'+won(used)+' 사용'+(total?' / '+won(total):'')+'</small>'+(total?bar(used,total):'')+'</div>';
 const renderItem=({name,limit,spent})=>{
  const status=limit?remaining(spent,limit):'예산 미설정';
  const over=limit&&spent>limit?'over':'';
  return '<div class="budget-row"><div class="section-head"><div><strong>'+name+'</strong><small>'+won(spent)+' / '+(limit?won(limit):'미설정')+'</small></div><strong class="'+over+'">'+status+'</strong></div>'+(limit?bar(spent,limit):'')+'</div>';
 };
 const inactive=items.filter(item=>!item.limit&&!item.spent);
 const list=active.map(renderItem).join('')+(inactive.length?'<details class="budget-extra"><summary>미설정 항목 '+inactive.length+'개</summary>'+inactive.map(renderItem).join('')+'</details>':'');
 return '<section class="panel budget-panel"><div class="section-head"><h2>예산 한눈에</h2><button class="subtle" data-action="budget">예산 설정</button></div>'+overview+'<h3 class="budget-subheading">항목별 예산</h3>'+list+'</section>';
}
function fixedKey(record){
 return JSON.stringify([record.title.trim().replace(/\s+/g,' ').toLowerCase(),record.type,categoryFor(record.type,record.category),record.person]);
}
function fixedForecast(){
 const periodStart=iso(cursor), periodEnd=iso(end());
 const series=new Map();
 const actual=new Map();
 for(const record of state.records){
  if(!supportsRepeat(record.type)||record.date>periodEnd)continue;
  const id=fixedKey(record);
  if(record.date>=periodStart){
   const current=actual.get(id)??{amount:0,last:record};
   current.amount+=record.amount;
   if(record.date>=current.last.date)current.last=record;
   actual.set(id,current);
  }
  const latest=series.get(id);
  if((record.repeat||record.repeatStopped)&&(!latest||record.date>=latest.date))series.set(id,record);
 }
 return [...series].filter(([,record])=>record.repeat).map(([id,record])=>{
  const paid=actual.get(id);
  const sourceStart=periodFor(record.date);
  const sourceMonth=Number(record.date.slice(5,7))-1;
  const monthOffset=sourceMonth===sourceStart.getUTCMonth()?0:1;
  const dueDay=Number(record.date.slice(8));
  const targetMonth=cursor.getUTCMonth()+monthOffset;
  const year=cursor.getUTCFullYear();
  const target=iso(makeDate(year,targetMonth,Math.min(dueDay,makeDate(year,targetMonth+1,0).getUTCDate())));
  const followsPayday=record.type==='income'&&record.date===iso(sourceStart);
  const date=followsPayday||target<periodStart?periodStart:target>periodEnd?periodEnd:target;
  return {record,paid,date,amount:paid?.amount??record.amount};
 }).sort((a,b)=>a.date.localeCompare(b.date));
}
function fixedOverview(items,type,label){
 const recorded=items.reduce((total,item)=>total+(item.paid?.amount??0),0);
 const outstanding=items.reduce((total,item)=>total+(item.paid?0:item.amount),0);
 return '<div class="fixed-overview"><small>'+label+'</small><strong class="'+type+'">'+won(recorded+outstanding)+'</strong><small>기록 완료 '+won(recorded)+' · 남은 예상 '+won(outstanding)+'</small></div>';
}
function fixedPanel(){
 const items=fixedForecast();
 const kinds=[['income','고정수입'],['expense','고정지출']];
 const heading='<h2>월 반복 수입·지출</h2>';
 const people=['아내','남편'].map(person=>{
  const sections=kinds.map(([type,label])=>{
   const matching=items.filter(item=>item.record.person===person&&item.record.type===type);
   const title=esc(personLabel(person))+' '+label;
   const header='<div class="section-head"><h4>'+label+'</h4><button type="button" class="subtle" data-repeat-person="'+person+'" data-repeat-type="'+type+'" aria-label="'+title+' 추가">＋ 추가</button></div>';
   const rows=matching.map(({record,paid,date,amount})=>{
    const action=paid?'data-id="'+esc(paid.last.id)+'"':'data-fixed="'+esc(record.id)+'"';
    return '<div class="fixed-row"><div><strong>'+esc(record.title)+'</strong><small>'+esc(categoryFor(type,record.category))+' · '+(paid?'기록 완료':dayLabel(date)+' 예상')+'</small></div><div><strong>'+won(amount)+'</strong><button class="subtle" '+action+'>'+(paid?'기록 보기':'기록하기')+'</button></div></div>';
   }).join('');
   return '<section class="fixed-person-section">'+header+(matching.length?fixedOverview(matching,type,'이번 기간 예상')+rows:'<p class="fixed-note muted">등록된 '+label+'이 없어요.</p>')+'</section>';
  }).join('');
  return '<section class="fixed-person"><h3>'+esc(personLabel(person))+'</h3>'+sections+'</section>';
 }).join('');
 return '<section class="panel fixed-panel fixed-list">'+heading+'<div class="fixed-people">'+people+'</div><p class="fixed-note muted">최근 반복 기록을 기준으로 계산해요. 거래를 저장하면 실제 수입·지출에 반영돼요.</p></section>';
}

function calendar(rs){
 const active=new Set(rs.map(r=>r.date)), days=[];
 for(let d=new Date(cursor);d<=end();d.setUTCDate(d.getUTCDate()+1)){
  const date=iso(d);
  days.push('<button aria-label="'+dayLabel(date)+'" data-day="'+date+'" class="'+(selectedDay===date?'selected':active.has(date)?'marked':'')+'">'+d.getUTCDate()+'</button>');
 }
 return '<div class="calendar">'+['일','월','화','수','목','금','토'].map(d=>'<small>'+d+'</small>').join('')+'<span></span>'.repeat(cursor.getUTCDay())+days.join('')+'</div>';
}
const spendingPeople = [['아내','first'],['남편','second']];
function personalStats(rs){
 const limits=state.personalBudgets?.[key()]??{};
 const cards=spendingPeople.map(([person,field])=>{
  const own=rs.filter(r=>r.person===person);
  const income=sum(own,'income'), spent=sum(own,'expense'), balance=income-spent;
  const limit=limits[field];
  const budgetNote=Number.isSafeInteger(limit)
   ? '<br><small>개인 예산 '+won(limit)+' · '+remaining(spent,limit)+'</small>'+bar(spent,limit)
   : '';
  return '<section class="person-card person-'+field+'"><h3>'+esc(personLabel(person))+'</h3><div class="person-totals"><div><small>쓴 금액</small><strong>'+won(spent)+'</strong></div><div><small>남은 돈</small><strong class="'+(balance<0?'over':'')+'">'+won(balance)+'</strong></div></div><small>기록한 수입 '+won(income)+'</small>'+budgetNote+'</section>';
 }).join('');
 return '<section class="panel personal-stats"><div class="section-head"><h2>개인별 지출</h2><button type="button" class="subtle" data-action="personal-budget">개인 예산 설정</button></div><p class="note muted">남은 돈은 선택한 기간의 개인별 수입에서 지출을 뺀 금액이에요.</p><div class="personal-cards">'+cards+'</div></section>';
}
function openPersonalBudget(){
 editing=null;budgetMode='personal';$('#form-title').textContent='개인 예산 설정';$('#remove').hidden=true;$('#error').textContent='';
 const limits=state.personalBudgets?.[key()]??{};
 $('#fields').innerHTML='<p class="note muted">선택한 기간에 각자 쓸 금액을 입력하세요. 비워두면 개인 예산 잔액을 표시하지 않아요.</p><div class="budget-fields">'+spendingPeople.map(([person,field])=>'<label>'+esc(personLabel(person))+' <span>(원)</span><input name="'+field+'" type="number" min="0" max="999999999999" step="1" value="'+esc(limits[field])+'"></label>').join('')+'</div>';
 $('#dialog').showModal();
}

function stats(rs){
 const total=sum(rs,'expense');
 return '<section class="panel"><h2>카테고리별 지출</h2>'+categories.map(c=>{
  const value=sum(rs.filter(r=>r.category===c),'expense');
  return '<div class="budget-row"><div class="section-head"><strong>'+c+'</strong><strong>'+won(value)+'</strong></div>'+bar(value,total)+'</div>';
 }).join('')+'</section>';
}
const assetKinds = {
 bank:'통장',check:'체크카드',card:'신용카드',deposit:'저축',investment:'주식',
 cash:'현금',other:'기타 자산',loan:'대출',debt:'기타 부채'
};
const isDebt = kind => ['card','loan','debt','mortgage'].includes(kind);
const paymentAsset = item => ['bank','check','card','cash'].includes(item.kind);
function debitBank(person, assets){
 const banks=assets.filter(item=>item.kind==='bank'&&item.person===person);
 const name=person==='남편'?'대희 통장':'지윤 통장';
 const named=banks.filter(item=>item.name.trim()===name);
 return named.length===1?named[0]:banks.length===1?banks[0]:null;
}
function debitCard(person, assets){
 const cards=assets.filter(item=>item.kind==='check'&&item.person===person);
 const name=person==='남편'?'대희 체크카드':'지윤 체크카드';
 const named=cards.filter(item=>item.name.trim()===name);
 return named.length===1?named[0]:cards.length===1?cards[0]:null;
}
function debitPaymentAsset(person, assets){
 const bank=debitBank(person,assets), card=debitCard(person,assets);
 return person==='남편'?card??bank:bank??card;
}
function expenseAssets(record, assets){
 const linked=assets.find(item=>item.id===record.assetId&&paymentAsset(item));
 if(!linked&&record.account==='통장'&&['아내','남편'].includes(record.person)){
  const bank=debitBank(record.person,assets);
  return bank?[bank.id]:[];
 }
 if((record.account!=='체크카드'&&linked?.kind!=='check')||!['아내','남편'].includes(record.person))return linked?[linked.id]:[];
 const own=linked?.person===record.person?linked:null;
 const bank=own?.kind==='bank'?own:debitBank(record.person,assets);
 const card=own?.kind==='check'?own:debitCard(record.person,assets);
 return [bank?.id??'debit-bank:'+record.person,card?.id??'debit-card:'+record.person];
}
const paymentLabels={bank:'통장',check:'체크카드',card:'신용카드',cash:'현금'};
function paymentValue(record, assets){
 if(paymentMethods.includes(record?.account))return record.account;
 return paymentLabels[assets.find(item=>item.id===record?.assetId)?.kind]??'';
}
let paymentOrigin;
function recordPayment(payment, person, assets, original){
 if(payment==='체크카드'){
  const isDaehee=person==='남편';
  const asset=debitPaymentAsset(person,assets);
  if(!asset)throw Error(isDaehee
   ? '자산 탭에서 대희 체크카드나 대희 통장을 확인해 주세요. 체크카드가 여러 장이면 사용할 카드 이름을 ‘대희 체크카드’로 지정해 주세요.'
   : '자산 탭에서 지윤 소유의 통장을 ‘지윤 통장’이라는 이름으로 하나 등록해 주세요.');
  return {account:'체크카드',assetId:asset.id};
 }
 if(original&&payment===paymentValue(original,assets)&&(!original.assetId||original.person===person)){
  return {account:original.account??'',assetId:original.assetId??''};
 }
 return {account:payment,assetId:''};
}
let editingAsset = null;
let pendingOpeningAmount = '';
let assetPerson = null;
let assetKind = 'bank';
let assetDetail = '';
function assetTotals(owner, records, items, asOf){
 const bank=['아내','남편'].includes(owner)?debitBank(owner,items):null;
 const movements=records.filter(record=>record.person===owner&&record.date<=asOf);
 const cashFlow=sum(movements,'income')-sum(movements,'expense');
 const bankBalances=new Map(items.filter(item=>item.kind==='bank').map(item=>[item.id,item.date<=asOf?item.amount:0]));
 for(const record of movements){
  let bankId;
  if(record.type==='income'){
   bankId=record.assetId||(!['현금','신용카드','카드'].includes(record.account)?bank?.id:null);
  }
  if(record.type==='expense')bankId=expenseAssets(record,items).find(id=>bankBalances.has(id));
  if(bankBalances.has(bankId))bankBalances.set(bankId,bankBalances.get(bankId)+(record.type==='income'?record.amount:-record.amount));
 }
 const opening=items.filter(item=>['bank','cash'].includes(item.kind)&&item.date<=asOf).reduce((total,item)=>total+item.amount,0);
 const holdings=items.filter(item=>['deposit','investment','other'].includes(item.kind)&&item.date<=asOf).reduce((total,item)=>total+item.amount,0);
 const debt=items.filter(item=>item.kind!=='mortgage'&&isDebt(item.kind)).reduce((total,item)=>total+item.amount,0);
 return {bankBalances,opening,cashFlow,holdings,gross:opening+cashFlow+holdings,debt};
}
function assetsPanel(rs){
 const owner=assetPerson??state.defaultPerson??'아내';
 const items=state.assets?.filter(item=>item.person===owner);
 if(!items)return '<section class="panel"><h2>자산</h2><p class="empty">자산을 불러오지 못했어요. 페이지를 새로고침해 주세요.</p></section>';
 const asOf=dates();
 const {bankBalances,opening,cashFlow,holdings,gross,debt}=assetTotals(owner,state.records,items,asOf);
 const totals=[['총자산',gross],['총부채',debt],['순자산',gross-debt]];
 const summary='<div class="summary asset-summary">'+totals.map(([title,value])=>'<div class="metric"><span>'+title+'</span><strong>'+won(value)+'</strong></div>').join('')+'</div>';
 const allExpenses=rs.filter(r=>r.type==='expense').map(record=>({record,ids:expenseAssets(record,state.assets)}));
 const unlinked=allExpenses.filter(({record,ids})=>record.person===owner&&!ids.length).map(({record})=>record);
 const ownerTabs=['아내','남편','공동'].map(p=>'<button data-asset-person="'+p+'" aria-pressed="'+(owner===p)+'">'+esc(personLabel(p))+'</button>').join('');
 const kindTabs=Object.entries(assetKinds).map(([kind,label])=>'<button data-asset-kind="'+kind+'" aria-pressed="'+(assetKind===kind)+'">'+label+'</button>').join('');
 const list=items.filter(item=>item.kind===assetKind).sort((a,b)=>a.name.localeCompare(b.name,'ko'));
 const fallbackId=(assetKind==='bank'?'debit-bank:':'debit-card:')+owner;
 if(['bank','check'].includes(assetKind)&&allExpenses.some(({ids})=>ids.includes(fallbackId))){
  list.push({id:fallbackId,kind:assetKind,virtual:true,name:assetKind==='bank'?'연결 통장 미지정':personLabel(owner)+' 체크카드 사용 내역'});
 }
 const cards=list.map(item=>{
  const linked=paymentAsset(item)?allExpenses.filter(({ids})=>ids.includes(item.id)).map(({record})=>record):[];
  const balanceLabel={card:'미결제액',investment:'평가금액'}[item.kind]??(isDebt(item.kind)?'갚을 금액':'잔액');
  return '<article class="asset-card"><div class="section-head"><div><h3>'+esc(item.name)+'</h3>'+
   (item.kind==='check'||item.virtual?'':bankBalances.has(item.id)?'<p class="muted">가계부 기준 잔액 '+won(bankBalances.get(item.id))+' · '+esc(asOf)+' 기준</p>':'<p class="muted">'+balanceLabel+' '+won(item.amount)+' · '+esc(item.date)+' 기준</p>')+
   '</div>'+(item.virtual?'':'<button data-asset="'+esc(item.id)+'">수정</button>')+'</div>'+
   (paymentAsset(item)?'<button class="asset-spend" data-asset-detail="'+esc(item.id)+'" aria-expanded="'+(assetDetail===item.id)+'">기간 사용액 <strong>'+won(sum(linked,'expense'))+'</strong> · '+linked.length+'건</button>':'')+
   (assetDetail===item.id?assetTransactions(linked,'이 기간에 연결된 지출이 없어요.'):'')+'</article>';
 }).join('');
 return '<section class="panel"><h2>자산</h2><div class="asset-tabs" aria-label="자산 소유자">'+ownerTabs+'</div>'+summary+
  '<p class="note muted">통장·현금 시작 금액 <strong>'+won(opening)+'</strong> · 전체 기록 수입 − 지출 <strong>'+won(cashFlow)+'</strong> · 저축·주식·기타 자산 <strong>'+won(holdings)+'</strong></p>'+
  '<p class="note muted">이체는 수입·지출 집계에서, 주택자금대출은 총부채와 순자산 계산에서 제외해요.</p></section>'+
  '<section class="panel"><div class="section-head"><h2>자산별 사용 내역</h2><button class="primary" data-asset-add>＋ 추가</button></div>'+
  '<p class="note muted">집계 기간 '+esc($('#period').textContent)+'</p><div class="asset-tabs" aria-label="자산 종류">'+kindTabs+'</div>'+
  (cards||'<p class="muted asset-empty">등록한 '+assetKinds[assetKind]+' 항목이 없어요.</p>')+
  (unlinked.length?'<details class="asset-unlinked"><summary>자산 미지정 지출 '+unlinked.length+'건 · '+won(sum(unlinked,'expense'))+'</summary><p class="note muted">거래를 눌러 계좌·결제수단을 지정할 수 있어요.</p>'+assetTransactions(unlinked,'')+'</details>':'')+'</section>'+
  '<section class="panel asset-mortgages"><div class="section-head"><h2>주택자금대출</h2><button data-asset-add="mortgage">＋ 추가</button></div>'+
  (items.filter(item=>item.kind==='mortgage').map(item=>'<button class="row" data-asset="'+esc(item.id)+'"><span class="tx"><strong>'+esc(item.name)+'</strong><small>'+esc(item.date)+' 기준</small></span><strong class="amount expense">'+won(item.amount)+'</strong></button>').join('')||'<p class="muted asset-empty">등록한 주택자금대출이 없어요.</p>')+'</section>';
}
function assetTransactions(records, empty){
 return records.map(r=>'<button class="row" data-id="'+esc(r.id)+'"><span class="tx"><strong>'+esc(r.title)+'</strong><small>'+esc(r.date)+' · '+esc(personLabel(r.person))+' · '+esc(r.account)+'</small></span><strong class="amount expense">'+won(r.amount)+'</strong></button>').join('')||'<p class="note muted">'+empty+'</p>';
}
function openAsset(item, kind=assetKind){
 const form=$('#asset-form');
 editingAsset=item?.id??null;
 $('#asset-title').textContent=item?'자산 수정':'자산 추가';
 $('#asset-error').textContent='';
 $('#asset-remove').hidden=!item;
 form.elements.kind.value=item?.kind??kind;
 form.elements.name.value=item?.name??'';
 form.elements.amount.value=formatAmount(String(item?.amount??''));
 form.elements.person.innerHTML=personOptions(['아내','남편','공동'],item?.person??assetPerson??state.defaultPerson??'아내');
 form.elements.date.value=item?.date??today;
 form.elements.memo.value=item?.memo??'';
 form.elements.balanceMode.value='';
 pendingOpeningAmount=form.elements.amount.value;
 updateAssetAmountLabel();
 $('#asset-dialog').showModal();
}
function assetBalance(item, asOf=dates()){
 const assets=state.assets.filter(asset=>asset.person===item.person);
 return assetTotals(item.person,state.records,assets,asOf).bankBalances.get(item.id);
}
function editBank(form){
 const item=state.assets?.find(asset=>asset.id===editingAsset);
 return item?.kind==='bank'&&form.elements.kind.value==='bank'?item:null;
}
function updateDifferencePreview(form){
 const note=$('#asset-difference-note');
 const item=editBank(form);
 const difference=!!item&&form.elements.balanceMode.value==='difference';
 note.hidden=!difference;
 if(!difference)return;
 const balance=assetBalance(item);
 const raw=form.elements.amount.value.replace(/,/g,'');
 const delta=Number(raw)-balance;
 note.textContent='가계부 잔액 '+won(balance)+(raw?' · 기록할 차액 '+(delta>0?'+':'')+won(delta):'');
}
function updateAssetAmountLabel(){
 const form=$('#asset-form');
 const {kind,amount,date,memo,balanceMode}=form.elements;
 const bank=editBank(form);
 const difference=!!bank&&balanceMode.value==='difference';
 $('#asset-balance-mode').hidden=!bank;
 for(const name of ['kind','person','name','date','memo'])form.elements[name].disabled=difference;
 const check=kind.value==='check';
 amount.closest('label').hidden=date.closest('label').hidden=check;
 amount.required=date.required=!check;
 $('#asset-date-label').textContent=kind.value==='bank'||kind.value==='cash'?'시작 금액 등록일':'잔액 기준일';
 memo.maxLength=check?493:kind.value==='mortgage'?491:500;
 $('#asset-amount-label').textContent=difference?'실제 통장 잔액':({bank:'시작 금액',cash:'시작 금액',card:'미결제액',investment:'현재 평가금액'}[kind.value]??(isDebt(kind.value)?'갚을 금액':'현재 잔액'));
 $('#asset-opening-note').hidden=difference||(kind.value!=='bank'&&kind.value!=='cash');
 updateDifferencePreview(form);
}
$('#asset-form').addEventListener('change',event=>{
 if(event.target.name==='kind')updateAssetAmountLabel();
 if(event.target.name==='balanceMode'){
  const form=event.currentTarget;
  const bank=editBank(form);
  if(bank&&event.target.value==='difference'){
   pendingOpeningAmount=form.elements.amount.value;
   if(Number(pendingOpeningAmount.replace(/,/g,''))===bank.amount)form.elements.amount.value='';
  }else if(form.elements.kind.disabled){
   form.elements.amount.value=pendingOpeningAmount;
  }
  updateAssetAmountLabel();
 }
});
$('#asset-form').addEventListener('input',event=>{
 if(event.target.name==='amount'&&!event.isComposing)formatAmountInput(event.target);
 if(event.target.name==='amount')updateDifferencePreview(event.currentTarget);
});
$('#asset-form').addEventListener('compositionend',event=>{
 if(event.target.name==='amount'){
  formatAmountInput(event.target);
  updateDifferencePreview(event.currentTarget);
 }
});
$('#asset-close').onclick=()=>$('#asset-dialog').close();
$('#asset-form').addEventListener('submit',async event=>{
 event.preventDefault();
 const form=event.currentTarget, data=new FormData(form);
 const submit=form.querySelector('[type=submit]');
 const raw=data.get('kind')==='check'?'0':String(data.get('amount')).replace(/[,\s]/g,'');
 const amount=Number(raw);
 const name=String(data.get('name')).trim();
 const error=$('#asset-error');
 error.textContent='';
 const bank=editBank(form);
 if(bank&&amount!==bank.amount&&!data.get('balanceMode')){
  error.textContent='통장 차액으로 기록할지, 시작 금액을 바꿀지 선택해 주세요.';
  form.elements.balanceMode.focus();
  return;
 }
 if(bank&&data.get('balanceMode')==='difference'){
  const date=dates();
  const delta=amount-assetBalance(bank,date);
  if(!/^\d+$/.test(raw)||!Number.isSafeInteger(amount)||amount>999999999999||Math.abs(delta)>999999999999){
   error.textContent='실제 잔액과 차액을 확인해 주세요.';
   return;
  }
  if(!delta){
   error.textContent='가계부 잔액과 같아서 기록할 차액이 없어요.';
   return;
  }
  const record={id:crypto.randomUUID(),title:'통장 차액',type:delta>0?'income':'expense',amount:Math.abs(delta),
   category:delta>0?'기타 수입':'기타',date,person:bank.person,account:bank.name,assetId:bank.id,memo:''};
  submit.disabled=true;
  try{
   await persist({...state,records:[...state.records,record]});
   $('#asset-dialog').close();
   notify('통장 차액을 기록했어요.');
  }catch{error.textContent='통장 차액을 저장하지 못했어요. 다시 시도해 주세요.';}
  finally{submit.disabled=false;}
  return;
 }
 if(String(data.get('memo')).trim().length>form.elements.memo.maxLength){
  error.textContent='메모를 '+form.elements.memo.maxLength+'자 이하로 줄여 주세요.';
  return;
 }
 if(!name||!/^\d+$/.test(raw)||!Number.isSafeInteger(amount)||amount>999999999999){
  error.textContent='이름과 잔액을 확인해 주세요. 금액은 0원부터 입력할 수 있어요.';
  return;
 }
 const id=editingAsset??crypto.randomUUID();
 const item={id,name,amount,...Object.fromEntries(['kind','person','date','memo'].map(key=>[key,String(data.get(key)).trim()]))};
 submit.disabled=true;
 try{
  await sharedLedger.saveAsset(item);
  assetPerson=item.person;
  if(item.kind!=='mortgage')assetKind=item.kind;
  $('#asset-dialog').close();
  render();
  notify('저장했어요.');
 }catch{
  error.textContent='자산을 저장하지 못했어요. 다시 시도해 주세요.';
 }finally{submit.disabled=false;}
});
$('#asset-remove').onclick=async event=>{
 const id=editingAsset;
 if(!id||!confirm('이 자산 항목을 삭제할까요?'))return;
 const button=event.currentTarget;
 button.disabled=true;
 try{
  await sharedLedger.deleteAsset(id);
  $('#asset-dialog').close();
  notify('삭제했어요.');
 }catch{$('#asset-error').textContent='자산을 삭제하지 못했어요.';}
 finally{button.disabled=false;}
};

function render(){
 const periodEnd=end();
 $('#period').textContent=periodDateLabel(cursor,true)+' ~ '+periodDateLabel(periodEnd,periodEnd.getUTCFullYear()!==cursor.getUTCFullYear());
 document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-current',String(b.dataset.tab===tab)));
 const rs=rows();
 $('#period-bar').hidden=tab==='assets';
 if(tab==='assets'){$('#content').innerHTML=assetsPanel(rs);return;}
 if(tab==='budget'){$('#content').innerHTML=budget(rs)+fixedPanel();return;}
 if(tab==='stats'){$('#content').innerHTML=personalStats(rs)+summary(rs)+stats(rs);return;}
 if(tab==='memories'){
  const memories=rs.filter(r=>r.photo||r.sample);
  $('#content').innerHTML='<section class="panel"><h2>사진으로 남긴 추억</h2>'+(memories.length?'<div class="gallery">'+memories.map(r=>'<button class="memory" data-id="'+esc(r.id)+'">'+img(r,'')+'<div class="caption"><strong>'+esc(r.title)+'</strong><br><small>'+dayLabel(r.date)+' · '+esc(r.memo||personLabel(r.person))+'</small></div></button>').join('')+'</div>':'<p class="empty">사진을 첨부한 기록이 여기에 보여요.</p>')+'</section>';return;
 }
 const filtered=rs.filter(r=>(person==='전체'||r.person===person)&&[r.title,r.account,personLabel(r.person),categoryFor(r.type,r.category),r.memo].join(' ').toLowerCase().includes(query.toLowerCase()));
 const ledger='<section class="panel"><h2>거래 내역</h2><div class="seg">'+['일일','달력','월별'].map(v=>'<button data-view="'+v+'" class="'+(view===v?'selected':'')+'">'+v+'</button>').join('')+'</div><div class="filters"><input id="search" type="search" aria-label="거래 검색" placeholder="거래·카테고리 검색" value="'+esc(query)+'"><select id="person" aria-label="결제한 사람">'+personOptions(['전체','아내','남편'],person)+'</select></div><div id="results">'+ledgerResults(filtered)+'</div></section>';
 $('#content').innerHTML=ledger;
}
function ledgerResults(filtered){
 if(view==='달력')return calendar(filtered)+list(selectedDay?filtered.filter(r=>r.date===selectedDay):filtered);
 if(view==='월별')return [...new Set(filtered.map(r=>r.date.slice(0,7)))].map(m=>'<h3>'+m.replace('-','년 ')+'월</h3>'+summary(filtered.filter(r=>r.date.startsWith(m)))).join('')||'<p class="empty">이 기간에 해당하는 기록이 없어요.</p>';
 return list(filtered);
}
function options(items,value){return items.map(item=>'<option'+(item===value?' selected':'')+'>'+esc(item)+'</option>').join('');}
function updatePaymentHint(){
 const form=$('#form');
 const hint=$('#payment-hint');
 const isCheck=form.elements.payment.value==='체크카드';
 const legacy=!form.elements.payment.value&&paymentOrigin?.account;
 hint.hidden=!isCheck&&!legacy;
 const target=isCheck?debitPaymentAsset(form.elements.person.value,state.assets??[]):null;
 hint.textContent=isCheck?(target?target.name+'에 자동으로 연결돼요.':'자산 탭에서 연결할 계좌나 체크카드를 확인해 주세요.'):legacy?'기존 결제수단: '+legacy:'';
}
function updateRecordCategory(){
 const {type,category}=document.querySelector('#form').elements;
 category.innerHTML=options(categoriesFor(type.value),categoryFor(type.value,category.value));
 document.querySelector('#repeat-field').hidden=!supportsRepeat(type.value);
}
function openRecord(r, draft=false){
 const type=r?.type??'expense';
 budgetMode=false;editing=draft?null:r?.id??null;photo=r?.photo??null;
 $('#form-title').textContent=editing?'기록 상세':'새 기록';$('#remove').hidden=!editing;$('#error').textContent='';
 $('#fields').innerHTML='<div class="field-grid"><label>유형<select name="type">'+Object.entries(types).map(([k,v])=>'<option value="'+k+'"'+(k===r?.type?' selected':'')+'>'+v+'</option>').join('')+'</select></label><label>금액<input name="amount" type="text" inputmode="numeric" required value="'+formatAmount(String(r?.amount??''))+'"></label><label class="full">거래 이름<input name="title" required maxlength="80" value="'+esc(r?.title)+'"></label><label>날짜<input name="date" type="date" required value="'+esc(r?.date??(key()===iso(anchor).slice(0,7)?today:iso(cursor)))+'"></label><label>항목<select name="category">'+options(categoriesFor(type),categoryFor(type,r?.category))+'</select></label><label>결제한 사람<select name="person">'+personOptions(r?.person==='공동'?['아내','남편','공동']:['아내','남편'],r?.person??state?.defaultPerson)+'</select></label><label>계좌·결제수단<select name="payment" aria-describedby="payment-hint"></select><small id="payment-hint" hidden>지윤 통장에 자동으로 연결돼요.</small></label><label class="full">메모<textarea name="memo" maxlength="500">'+esc(r?.memo)+'</textarea></label><label class="full">사진 첨부<input name="photo" type="file" accept="image/*"></label><div class="full" id="photo-preview">'+(r?img(r,'preview-photo'):'')+'</div><label class="full" id="repeat-field"><span><input style="width:auto;min-height:0" name="repeat" type="checkbox" '+(r?.repeat?'checked':'')+'> 매월 반복 표시</span><small>다음 기간의 고정 수입·지출 예상에 포함돼요.</small></label></div>'+(r?.source?'<p class="note muted">'+esc(r.source)+'</p>':'');
 updateRecordCategory();
 paymentOrigin=r?.id||r?.account||r?.assetId?r:null;
 const payment=$('#form').elements.payment;
 payment.innerHTML=options(paymentMethods);
 payment.value=paymentValue(paymentOrigin,state.assets??[]);
 payment.required=!paymentOrigin;
 updatePaymentHint();
 $('#dialog').showModal();
}
function openBudget(){
 editing=null;budgetMode=true;$('#form-title').textContent='기간 예산 설정';$('#remove').hidden=true;$('#error').textContent='';
 const values=budgetLimits();
 $('#fields').innerHTML='<div class="budget-fields">'+categories.map((c,i)=>'<label>'+c+' <span>(원)</span><input name="budget'+i+'" type="number" min="0" max="999999999999" step="1" required value="'+values[i]+'"></label>').join('')+'</div>';
 $('#dialog').showModal();
}
async function compress(file){
 const url=URL.createObjectURL(file);
 try{
  const image=new Image();image.src=url;await image.decode();
  let scale=Math.min(1,1400/Math.max(image.width,image.height));
 const canvas=document.createElement('canvas');
 for(let attempt=0;attempt<5;attempt++){
  canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
  const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
  const photo=canvas.toDataURL('image/jpeg',0.8);
  if(photo.length<=640000)return photo;
  scale*=0.75;
 }
 throw new Error('사진 용량이 너무 커요.');
 }finally{URL.revokeObjectURL(url);}
}
$('#form').addEventListener('change',event=>{
 if(event.target.name==='type')updateRecordCategory();
 if(event.target.name==='payment'||event.target.name==='person')updatePaymentHint();
});
$('#form').addEventListener('input',event=>{
 if(event.target.name==='amount'&&!event.isComposing)formatAmountInput(event.target);
});
$('#form').addEventListener('compositionend',event=>{
 if(event.target.name==='amount')formatAmountInput(event.target);
});
$('#form').addEventListener('submit',async e=>{
 e.preventDefault();
 const submit=e.currentTarget.querySelector('[type=submit]'), data=new FormData(e.currentTarget);
 submit.disabled=true;$('#error').textContent='';
 try{
  if(budgetMode==='personal'){
   const edits=spendingPeople.flatMap(([,field])=>{
    const raw=String(data.get(field)).trim();
    const amount=raw===''?null:Number(raw);
    if(amount!==null&&(!Number.isSafeInteger(amount)||amount<0||amount>999999999999)){
     throw new Error('개인 예산은 0원 이상 정수로 입력해 주세요.');
    }
    const original=e.currentTarget.elements[field].defaultValue;
    return raw===original?[]:[[field,amount]];
   });
   if(edits.length)await sharedLedger.savePersonalBudget(key(),Object.fromEntries(edits));
   $('#dialog').close();render();notify('저장했어요.');
   return;
  }
  const baseline=state;
  const next=structuredClone(baseline);
  if(budgetMode)next.budgets[key()]=categories.map((_,i)=>Number(data.get('budget'+i)));
  else{
   const rawAmount=String(data.get('amount')).replace(/[ ,\s]/g,'');
   const amount=Number(rawAmount);
   if(!/^\d+$/.test(rawAmount)||!Number.isSafeInteger(amount)||amount<1||amount>999999999999){
    throw new Error('금액을 1원 이상 999,999,999,999원 이하의 정수로 입력해 주세요.');
   }
   const previous=state.records.find(r=>r.id===editing), file=data.get('photo');
   if(file?.size){try{photo=await compress(file);}catch{throw new Error('이 사진을 읽을 수 없어요. JPG나 PNG 사진으로 다시 시도해 주세요.');}}
   const payment=recordPayment(String(data.get('payment')??''),data.get('person'),state.assets??[],paymentOrigin);
   const record={...payment,...Object.fromEntries(['type','title','date','category','person','memo'].map(k=>[k,String(data.get(k)).trim()])),id:editing??(globalThis.crypto?.randomUUID?.()??String(Date.now())),amount,photo,sample:!photo&&!!previous?.sample,source:previous?.source??'',repeat:data.has('repeat'),repeatStopped:!data.has('repeat')&&!!(previous?.repeat||previous?.repeatStopped)};
   record.category=categoryFor(record.type,record.category);
   record.repeat=supportsRepeat(record.type)&&record.repeat;
   if(!record.title)throw new Error('거래 이름을 입력해 주세요.');
   next.records=next.records.filter(r=>r.id!==record.id).concat(record);
  }
  await persist(next,baseline);$('#dialog').close();render();notify('저장했어요.');
 }catch(error){$('#error').textContent=error instanceof Error?error.message:'저장할 수 없어요. 브라우저 저장 공간을 확인해 주세요.';}
 finally{submit.disabled=false;}
});
$('#remove').onclick=async ()=>{
 if(!editing||!confirm('이 기록을 삭제할까요?'))return;
 try{await persist({...state,records:state.records.filter(r=>r.id!==editing)});$('#dialog').close();render();notify('삭제했어요.');}
 catch{$('#error').textContent='삭제하지 못했어요. 다시 시도해 주세요.';}
};
$('#close').onclick=()=>$('#dialog').close();
$('#add').onclick=()=>{if(state)openRecord();};
$('#nav').onclick=e=>{const b=e.target.closest('[data-tab]');if(b&&state){tab=b.dataset.tab;render();}};
for(const [id,delta] of [['prev',-1],['next',1]])$('#'+id).onclick=()=>{if(state){cursor=periodStart(cursor.getUTCFullYear(),cursor.getUTCMonth()+delta);selectedDay='';render();}};
$('#content').onclick=e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.dataset.assetPerson){assetPerson=b.dataset.assetPerson;assetDetail='';render();return;}
 if(b.dataset.assetKind){assetKind=b.dataset.assetKind;assetDetail='';render();return;}
 if(b.dataset.assetDetail){assetDetail=assetDetail===b.dataset.assetDetail?'':b.dataset.assetDetail;render();return;}
 if('assetAdd' in b.dataset){openAsset(null,b.dataset.assetAdd||assetKind);return;}
 if(b.dataset.asset){const item=state.assets?.find(asset=>asset.id===b.dataset.asset);if(item)openAsset(item);return;}
 if(b.dataset.recordDate){openRecord({date:b.dataset.recordDate},true);return;}
 if(b.dataset.id)openRecord(state.records.find(r=>r.id===b.dataset.id));
 if(b.dataset.action==='budget')openBudget();
 if(b.dataset.action==='personal-budget')openPersonalBudget();
 if(b.dataset.repeatPerson){
  openRecord({type:b.dataset.repeatType,person:b.dataset.repeatPerson,repeat:true},true);
  return;
 }
 if(b.dataset.fixed){
  const item=fixedForecast().find(({record})=>record.id===b.dataset.fixed);
  if(item){
   const {type,title,category,person,account,assetId,amount}=item.record;
   openRecord({type,title,category,person,account,assetId,amount,date:item.date,repeat:true},true);
  }
 }
 if(b.dataset.view){view=b.dataset.view;selectedDay='';render();}
 if(b.dataset.day){selectedDay=selectedDay===b.dataset.day?'':b.dataset.day;render();}
};
$('#content').oninput=e=>{
 if(e.target.id!=='search')return;
 query=e.target.value;
 const filtered=rows().filter(r=>(person==='전체'||r.person===person)&&[r.title,r.account,personLabel(r.person),categoryFor(r.type,r.category),r.memo].join(' ').toLowerCase().includes(query.toLowerCase()));
 $('#results').innerHTML=ledgerResults(filtered);
};
$('#content').onchange=e=>{if(e.target.id==='person'){person=e.target.value;render();}};
async function startSharedLedger(){
 const {connectLedger}=await import('./shared-ledger.js?v=asset-wallets-home-loan');
 sharedLedger=await connectLedger({
  showLedger(data){
   state=data;
   $('#ledger-app').hidden=false;
   $('#login-panel').hidden=true;
   render();
  },
  hideLedger(){
   state=null;
   if($('#dialog').open)$('#dialog').close();
   if($('#asset-dialog').open)$('#asset-dialog').close();
   $('#content').replaceChildren();
   $('#toast').textContent='';
   $('#ledger-app').hidden=true;
   $('#login-panel').hidden=false;
  }
 });
}
startSharedLedger().catch(()=>{
 $('#login-message').textContent='로그인 연결을 불러오지 못했어요. 페이지를 새로고침해 주세요.';
});
