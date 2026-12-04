import test from 'node:test';
import assert from 'node:assert/strict';
import {createPortalAuth} from '../server/portal-auth.js';
import {emailKey} from '../server/policy.js';
const HOUR=3600000, DAY=24*HOUR;
function fixture({failMail=false, retry=false}={}) {
  let time=DAY, root={access:{},app:{usuarios:{},alumnos:{a1:{id:'a1'}}}}, attempts=[];
  for(let i=0;i<200;i++) {
    const user={id:'u'+i,email:`person${i}@example.test`,roles:['alumno'],activo:true,alumnosIds:['a1']};
    root.access[emailKey(user.email)]=user.id;root.app.usuarios[user.id]=user;
  }
  const store={transaction:async fn=>{
    // Simulate Firebase re-running a discarded callback before committing.
    if(retry)fn(structuredClone(root));
    root=fn(structuredClone(root));return structuredClone(root);
  }};
  const auth=createPortalAuth({secret:'test-only-secret'.repeat(4),now:()=>time,mail:{send:async message=>{attempts.push(message);if(failMail)throw new Error('simulated');}}});
  return {root:()=>root, attempts, advance:ms=>{time+=ms;}, send:i=>auth.request(store,`person${i}@example.test`),auth,store};
}
test('original two-recipient attack cannot drain global capacity; unrelated recipient receives OTP',async()=>{
 const f=fixture();
 for(let i=0;i<100;i++){await f.send(i%2);f.advance(31000);}
 assert.equal(f.attempts.length,6);
 await f.send(2);assert.equal(f.attempts.length,7);
});
test('rolling hourly and daily recipient quotas survive verification and challenge deletion',async()=>{
 const f=fixture();
 for(let i=0;i<10;i++) {
   if(i>0)f.advance(i%3===0?HOUR:60000);
   await f.send(0);
   const code=f.attempts.at(-1).text.match(/\b\d{8}\b/)[0];
   await f.auth.verify(f.store,'person0@example.test',code);
 }
 assert.equal(f.attempts.length,10);f.advance(HOUR);await f.send(0);assert.equal(f.attempts.length,10);
 f.advance(DAY);await f.send(0);assert.equal(f.attempts.length,11);
});
test('exact rolling-hour boundary releases recipient capacity without fixed-window double bursts',async()=>{
 const f=fixture();await f.send(0);f.advance(60000);await f.send(0);f.advance(60000);await f.send(0);
 f.advance(HOUR-120001);await f.send(0);assert.equal(f.attempts.length,3);
 f.advance(1);await f.send(0);assert.equal(f.attempts.length,4);
 f.advance(60000);await f.send(0);assert.equal(f.attempts.length,5);
});
test('repeat traffic stops at 40 and first destinations retain capacity up to the global 100',async()=>{
 const f=fixture();
 for(let i=0;i<20;i++)await f.send(i);
 for(let round=0;round<2;round++){f.advance(60000);for(let i=0;i<20;i++)await f.send(i);}
 assert.equal(f.attempts.length,60);
 await f.send(20);f.advance(60000);await f.send(20);assert.equal(f.attempts.length,61);
 for(let i=21;i<60;i++)await f.send(i);
 assert.equal(f.attempts.length,100);await f.send(60);assert.equal(f.attempts.length,100);
});
test('global rolling ceiling and legacy budget protect spend across boundaries and upgrades',async()=>{
 const f=fixture();f.root().portalMailBudget={start:DAY- HOUR+1000,count:99};
 await f.send(0);await f.send(1);assert.equal(f.attempts.length,1);
 f.advance(1000);for(let i=1;i<101;i++)await f.send(i);
 assert.equal(f.attempts.length,100);
 f.advance(HOUR-1001);await f.send(101);assert.equal(f.attempts.length,100);
 f.advance(1);await f.send(101);assert.equal(f.attempts.length,101);
});
test('concurrent reservations and transaction retries produce one send and consume one slot',async()=>{
 const f=fixture({retry:true});await Promise.all(Array.from({length:20},()=>f.send(0)));
 assert.equal(f.attempts.length,1);assert.equal(f.root().portalMailBudget.count,1);
 assert.equal(f.root().portalMailQuota.deliveries.length,1);
});
test('ambiguous delivery failures retain recipient and global spend reservations',async()=>{
 const f=fixture({failMail:true});
 for(let i=0;i<4;i++){await f.send(0);f.advance(60000);}
 assert.equal(f.attempts.length,3);assert.equal(f.root().portalMailBudget.count,3);
 assert.equal(f.root().portalChallenges[emailKey('person0@example.test')],undefined);
});
test('unknown recipients consume no quota and expired recipient histories are pruned',async()=>{
 const f=fixture();await f.send(999);assert.equal(f.root().portalMailQuota,undefined);
 await f.send(0);f.advance(DAY);await f.send(1);
 assert.deepEqual(Object.keys(f.root().portalMailQuota.recipients),[emailKey('person1@example.test')]);
});
test('concurrent distinct recipients cannot overspend the global budget',async()=>{
 const f=fixture({retry:true});await Promise.all(Array.from({length:150},(_,i)=>f.send(i)));
 assert.equal(f.attempts.length,100);assert.equal(f.root().portalMailBudget.count,100);
});
test('a rejected final transaction callback never sends a discarded reservation',async()=>{
 const f=fixture();
 const store={transaction:async fn=>{
   fn(structuredClone(f.root()));
   const latest=structuredClone(f.root());latest.portalMailBudget={start:DAY,count:100};
   return fn(latest);
 }};
 await f.auth.request(store,'person0@example.test');assert.equal(f.attempts.length,0);
});
