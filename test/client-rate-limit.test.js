import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
const script=readFileSync('client/database.js','utf8').replaceAll('export ','')+'\nwindow.apiTest={api,sync,set,downloadFile,onValue};';
function fixture(t) {
  const dom=new JSDOM('',{url:'https://school.example',runScripts:'outside-only'});
  t.after(()=>dom.window.close());
  const w=dom.window;
  let now=Date.parse('2026-12-04T10:00:00Z');
  w.Date.now=()=>now;
  w.eval(script);
  return {w,api:w.apiTest,advance:ms=>now+=ms};
}
for(const format of ['text','json','date','missing'])test(`429 ${format} preserves session and suppresses polling and writes until Retry-After`,async t=>{
  const {w,api,advance}=fixture(t);let calls=0,ended=0;
  w.addEventListener('access-ended',()=>ended++);
  const header=format==='date'?'Fri, 04 Dec 2026 10:01:00 GMT':format==='missing'?null:'60';
  w.fetch=async()=>{calls++;return new Response(format==='json'?JSON.stringify({error:'Limit'}):'Too many requests',{status:429,headers:header?{'Retry-After':header}:{}});};
  await assert.rejects(api.api('/api/database'),e=>e.status===429&&e.retryAfter===60&&/Espera 60 segundos/.test(e.message));
  for(let i=0;i<3;i++){advance(15000);await assert.rejects(api.sync(),e=>e.status===429);}
  await assert.rejects(api.set('config/test','test'),e=>e.status===429);
  await assert.rejects(api.downloadFile('test','test'),e=>e.status===429);
  assert.equal(calls,1);assert.equal(ended,0);
  advance(15000);
  w.fetch=async()=>{calls++;return new Response(JSON.stringify({value:{}}),{status:200});};
  await api.sync();assert.equal(calls,2);assert.equal(ended,0);
});
test('non-JSON server errors do not claim the session expired; real access denial still ends access',async t=>{
  const {w,api}=fixture(t);let ended=0;
  w.addEventListener('access-ended',()=>ended++);
  w.fetch=async()=>new Response('Unavailable',{status:503});
  await assert.rejects(api.api('/api/database'),e=>e.status===503&&!e.message.includes('caducado'));
  assert.equal(ended,0);
  w.fetch=async()=>new Response(JSON.stringify({error:'Acceso revocado'}),{status:403});
  await assert.rejects(api.api('/api/database'),/Acceso revocado/);assert.equal(ended,1);
});
