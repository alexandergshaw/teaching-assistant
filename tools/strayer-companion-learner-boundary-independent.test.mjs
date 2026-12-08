import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('./strayer-companion/assignment-assessment.js',import.meta.url),'utf8');
const url='https://canvas.strayer.edu/courses/12/gradebook/speed_grader?assignment_id=34&student_id=3&facAttempt=2';
for(const action of ['rating','verify','generate','captureDraft','submitCanvasAssessment','submitCanvasComment','verifyCanvasCompletion']){
  for(const fault of ['none','identity-denied','account-denied','stopped','moved-window','changed-url','pending-navigation','changed-document']){
    const events=[],worker={windowId:7},tab={id:8,url},top={documentId:'original-document'};
    let stopped=false;
    const finalAction=['submitCanvasAssessment','submitCanvasComment','verifyCanvasCompletion'].includes(action);
    const context=vm.createContext({
      execute:async(id,fn,args,frame)=>{
        events.push(args[1]);
        if(args[1]==='identity'){
          if(fault==='identity-denied')throw Error('Denied identity evidence');
          if(fault==='stopped')stopped=true;
          return {learnerEvidence:{private:true}};
        }
        assert.equal(frame.documentId,'original-document');
        if(fault==='changed-document')throw Error('Pinned document no longer exists');
        assert.deepEqual(args[2].learnerEvidence,{private:true});
        events.push('native-action');return {verified:true};
      },
      workerScope:async()=>{events.push('scope');},
      workerAuthorization:async()=>{events.push('account');return fault!=='account-denied';},
      pendingControl:()=>stopped,
      boundTab:async()=>({windowId:fault==='moved-window'?99:7,url:fault==='changed-url'?'https://example.org/':url,pendingUrl:fault==='pending-navigation'?'https://example.org/':undefined}),
      attemptKey:()=> 'canonical-attempt',sameNativeQueueUrl:(a,b)=>a===b,nativeQueueAttempt:()=>({canonical:'canonical-attempt'}),
      canvasDeliveryFinalBoundary:async()=>{
        events.push('delivery-boundary');
        if(['account-denied','moved-window','changed-url','pending-navigation'].includes(fault))throw Error('Final delivery authority changed');
        return top;
      },
    });
    vm.runInContext(source,context);
    const run=()=>context.executeGeneralAction(worker,tab,action,{},top);
    if(fault==='none'){
      assert.equal((await run()).verified,true,action);
      assert.ok(events.indexOf(finalAction?'delivery-boundary':'account')>events.indexOf('identity'),action);
      assert.ok(events.indexOf('native-action')>events.indexOf(finalAction?'delivery-boundary':'account'),action);
    }else{
      await assert.rejects(run,undefined,action+': '+fault);
      assert.ok(!events.includes('native-action'),action+': '+fault);
    }
  }
}
console.log('PASS independent learner wrapper: 7 native actions x 8 identity/account/control/window/navigation/document boundary cases');
