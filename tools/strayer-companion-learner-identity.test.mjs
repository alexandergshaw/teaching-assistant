import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {labPage} from './strayer-companion-assessment.test.mjs';

const source=readFileSync(new URL('./strayer-companion/assignment-assessment.js',import.meta.url),'utf8');
const url='https://canvas.strayer.edu/courses/12/gradebook/speed_grader?assignment_id=34&student_id=3&facAttempt=2';
function hash(value){
  let a=14695981039346656037n,b=7809847782465536322n;
  for(const char of value.toLowerCase().split(' ').sort().join(' ')){a=BigInt.asUintN(64,(a^BigInt(char.codePointAt(0)))*1099511628211n);b=BigInt.asUintN(64,(b^BigInt(char.codePointAt(0)))*1099511628211n);}
  return a.toString(16).padStart(16,'0')+b.toString(16).padStart(16,'0');
}
function fixture(){
  const page={body:{isContentEditable:true,innerText:'',innerHTML:'',querySelectorAll:()=>[]},top:{},reportDoc:{},reportSelf:{}};
  const lab=labPage(page,'Lab'),selector=lab.root.querySelector('nav').querySelectorAll('button')[1];
  // Observed React truncation: avatar initials and a separate ellipsis text node.
  selector.set_content('<span aria-hidden="true">EL</span>…');
  selector.querySelector('span').getClientRects=()=>[{}];
  lab.root.querySelector('#submission_to_view').remove();
  lab.root.insertAdjacentHTML('beforeend','<section id="native-submission">'+[90,91,92,93,94,95].map(id=>`<span><a href="https://canvas.strayer.edu/courses/12/assignments/34/submissions/3/originality_report/attachment_${id}?attempt=2"></a></span>`).join('')+'</section>');
  for(const element of lab.root.querySelectorAll('section,section *')){element.getClientRects=()=>[{}];if(element.hasAttribute('href'))element.href=element.getAttribute('href');}
  const official={submission:{id:700,assignment_id:34,user_id:3,attempt:2,anonymous_id:null,attachments:[90,91,92,93,94,95].map(id=>({id}))},user:{id:3,name:'Example Learner'}};
  const calls=[];let afterRead;
  const c=vm.createContext({URL,BigInt,AbortController,Date,setTimeout,clearTimeout,location:{href:url},navigator:{onLine:true},document:page.top,
    window:{frames:[page.reportSelf]},getComputedStyle:()=>({visibility:'visible'}),fetch:async(path,options)=>{
      calls.push({path,options});assert.equal(options.method,'GET');assert.equal(options.credentials,'same-origin');assert.equal(options.redirect,'error');
      const value=path.includes('/submissions/')?official.submission:official.user;
      return {ok:true,url:'https://canvas.strayer.edu'+path,json:async()=>{afterRead?.();return structuredClone(value);}};
    }});
  vm.runInContext(source,c);
  const context={title:'Lab',facTitle:'Lab',facRevision:'2',learnerHash:hash('Example Learner')};
  return {c,page,lab,selector,official,calls,context,afterRead(fn){afterRead=fn;},act:(action='inspect',extra={})=>c.generalAttemptAction(url,action,{...context,...extra})};
}

const valid=fixture(),inspection=await valid.act();assert.equal(inspection.ok,true,inspection.error);assert.equal(inspection.value.eligible,true);
assert.equal(valid.calls.length,2);assert.ok(inspection.value.proof.includes('official-truncated'));
const identity=await valid.act('identity');assert.equal(identity.ok,true,identity.error);
const proof={proof:inspection.value.proof,rubric:inspection.value.rubric,applied:[],choice:{criterionId:'criterion-0',ratingId:'rating-0'}};
assert.equal((await valid.act('rating',proof)).ok,false,'initials and URL cannot grant mutation authority');
assert.equal((await valid.act('rating',{...proof,learnerEvidence:identity.value.learnerEvidence})).ok,true);
assert.equal(valid.lab.ratings[0].clicks,1);
for(const mode of ['wrong-name','wrong-student','wrong-assignment','old-attempt','wrong-file','alias','wrong-link-student','wrong-link-attempt','foreign-link','no-reports','mismatching-full-name','conflicting-label','wrong-initials','changed-during-read','wrong-provenance']){
  const f=fixture();
  if(mode==='wrong-name')f.official.user.name='Other Learner';
  if(mode==='wrong-student')f.official.submission.user_id=4;
  if(mode==='wrong-assignment')f.official.submission.assignment_id=35;
  if(mode==='old-attempt')f.official.submission.attempt=1;
  if(mode==='wrong-file')f.official.submission.attachments.pop();
  if(mode==='alias')f.official.submission.anonymous_id='other';
  const anchor=f.lab.root.querySelector('section a');
  if(mode==='wrong-link-student')anchor.href=anchor.href.replace('/submissions/3/','/submissions/4/');
  if(mode==='wrong-link-attempt')anchor.href=anchor.href.replace('attempt=2','attempt=1');
  if(mode==='foreign-link')anchor.href=anchor.href.replace('canvas.strayer.edu','untrusted.example');
  if(mode==='no-reports')f.lab.root.querySelector('section').remove();
  if(mode==='mismatching-full-name')f.selector.set_content('<span>Other Learner</span>');
  if(mode==='conflicting-label')f.selector.setAttribute('aria-label','Other Learner');
  if(mode==='wrong-initials')f.selector.set_content('<span>OL</span>…');
  if(mode==='changed-during-read')f.afterRead(()=>{f.selector.set_content('<span>Other Learner</span>');});
  if(mode==='wrong-provenance'){const read=f.c.fetch;f.c.fetch=async(...args)=>({...await read(...args),url:'https://canvas.strayer.edu/api/v1/courses/12/users/4'});}
  const result=await f.act();assert.equal(result.ok,false,mode);assert.equal(f.lab.ratings[0].clicks,undefined,mode);
}
const stale=fixture(),original=await stale.act(),fresh=await stale.act('identity');
const staleProof={proof:original.value.proof,rubric:original.value.rubric,applied:[],choice:{criterionId:'criterion-0',ratingId:'rating-0'},learnerEvidence:fresh.value.learnerEvidence};
staleProof.learnerEvidence.verifiedAt-=6000;assert.equal((await stale.act('rating',staleProof)).ok,false);
staleProof.learnerEvidence.verifiedAt=Date.now();stale.lab.root.querySelector('section a').href=stale.lab.root.querySelector('section a').href.replace('attempt=2','attempt=1');
assert.equal((await stale.act('rating',staleProof)).ok,false,'stale native report evidence cannot be reused');
console.log('PASS truncated native learner requires official current identity plus six matching native report links; conflicts and stale mutation evidence refuse');

for(const mode of ['leading-native','trailing-legacy','both']){
  const f=fixture();
  // Identical rating labels retain their distinct positional IDs. The ordinary
  // word Selected is substantive and must survive native badge changes.
  for(const button of f.lab.ratings)button.set_content('Selected task evidence Exemplary 10 to &gt;5 pts');
  const initial=await f.act();assert.equal(initial.ok,true,initial.error);
  assert.ok(initial.value.rubric.every(row=>row.ratings.every(rating=>rating.description.startsWith('Selected task evidence'))));
  const applied=[];
  const perform=async(action,extra={})=>{
    const current=await f.act('identity');assert.equal(current.ok,true,current.error);
    return f.act(action,{proof:initial.value.proof,rubric:initial.value.rubric,applied,learnerEvidence:current.value.learnerEvidence,...extra});
  };
  for(let i=0;i<2;i++){
    const choice={criterionId:`criterion-${i}`,ratingId:'rating-0'};
    assert.equal((await perform('rating',{choice})).ok,true);
    applied.push(choice);
    const button=f.lab.ratings[i*2];
    // labPage's handler assigns row-specific numeric values; these synthetic
    // duplicate labels deliberately all carry 10 native points.
    f.lab.inputs[i].value='10';
    const label='Selected task evidence Exemplary 10 to &gt;5 pts';
    if(mode==='leading-native'){button.removeAttribute('aria-pressed');button.set_content('<span class="css-r9cwls-screenReaderContent">Selected</span>\n'+label);}
    if(mode==='trailing-legacy')button.set_content(label+' <span>Selected</span>');
    if(mode==='both')button.set_content('<span class="css-r9cwls-screenReaderContent">Selected</span>\n'+label+' <span>Selected</span>');
    const verified=await perform('verify');assert.equal(verified.ok,true,mode+' '+verified.error);
  }
  const completed=await perform('verifyCanvasCompletion');assert.equal(completed.ok,true,mode+' '+completed.error);
  f.lab.ratings[0].set_content('<span class="css-r9cwls-screenReaderContent">Selected</span>\nChanged substantive rubric 10 pts');
  assert.equal((await perform('verifyCanvasCompletion')).ok,false,'substantive status/rating changes cannot pass completion');
}
console.log('PASS native leading/trailing selection badges preserve frozen first/subsequent/completion rubric proof and literal Selected prose');
