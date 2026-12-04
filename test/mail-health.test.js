import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyMailError,createMonitoredMail} from '../server/mail-health.js';
import {createGmail} from '../server/gmail.js';
function fixture() {
  let root={},clock=1,answer={state:'healthy'};const logs=[];
  const store={read:async()=>structuredClone(root),transaction:async fn=>{root=fn(structuredClone(root));}};
  const mail={status:async()=>({connected:true}),checkHealth:async()=>answer,connect:async()=>{},send:async()=>{if(answer.state!=='healthy')throw Object.assign(new Error('sanitized'),{mailHealth:answer.state,uncertain:true});return 'accepted';}};
  const monitored=createMonitoredMail({mail,store,now:()=>clock++,log:e=>logs.push(e)});
  return {monitored,logs,store,mail,root:()=>root,set:state=>{answer={state};}};
}
test('OAuth invalid_grant is detected at HTTP 400 without misclassifying quotas or outages',()=>{
  assert.equal(classifyMailError({response:{status:400,data:{error:'invalid_grant'}}}),'reconnect_required');
  assert.equal(classifyMailError({response:{status:400,data:{error:'invalid_client'}}}),'configuration_error');
  for(const status of [429,500,503])assert.equal(classifyMailError({response:{status}}),'transient_error');
  assert.equal(classifyMailError({response:{status:403}}),'permission_error');
  assert.equal(classifyMailError(Error('private details')),'transient_error');
});
test('probe refreshes the token without sending mail and reports revoked grants',async()=>{
  let refreshes=0;const oauth={setCredentials:()=>{},getAccessToken:async()=>{refreshes++;throw {response:{status:400,data:{error:'invalid_grant',error_description:'SECRET'}}};},request:()=>assert.fail('must not send')};
  const mail=createGmail({projectId:'fake',origin:'https://school.test',sender:'sender@example.com',clientFactory:()=>oauth,secrets:{read:async name=>name.endsWith('oauth')?{client_id:'client',client_secret:'SECRET'}:{sender:'sender@example.com',clientId:'client',refresh_token:'SECRET'}}});
  assert.deepEqual(await mail.checkHealth(),{state:'reconnect_required'});assert.equal(refreshes,1);
  oauth.getAccessToken=async()=>({token:'SECRET'});assert.deepEqual(await mail.checkHealth(),{state:'healthy'});
});
test('failure survives restart, repeat failures remain observable, and recovery is a single transition',async()=>{
  const f=fixture();f.set('reconnect_required');await f.monitored.checkHealth();await f.monitored.checkHealth();
  assert.equal(f.root().mailHealth.state,'reconnect_required');
  assert.equal(f.logs.filter(e=>e.event==='mail_health').length,2); // Cloud Monitoring deduplicates globally.
  const restarted=createMonitoredMail({mail:f.mail,store:f.store,now:()=>100,log:e=>f.logs.push(e)});
  await restarted.connect('fake');await restarted.connect('fake');
  assert.equal(f.logs.filter(e=>e.event==='mail_recovered').length,1);
  assert.equal((await restarted.status()).health.state,'healthy');
  assert.doesNotMatch(JSON.stringify(f.logs),/SECRET|refresh_token|recipient/);
});
test('monitor persistence failure cannot turn accepted mail into a retry or hide the original send error',async()=>{
  const logs=[],failure=Object.assign(new Error('original'),{mailHealth:'reconnect_required',uncertain:false});
  const mail={send:async()=> 'accepted'};
  const monitored=createMonitoredMail({mail,store:{transaction:async()=>{throw Error('SECRET');}},log:e=>logs.push(e)});
  assert.equal(await monitored.send({}),'accepted');mail.send=async()=>{throw failure;};
  await assert.rejects(monitored.send({}),e=>e===failure);
  assert.ok(logs.some(e=>e.event==='mail_monitor_error'));assert.ok(logs.some(e=>e.state==='reconnect_required'));
  assert.doesNotMatch(JSON.stringify(logs),/SECRET/);
});
test('late observations cannot undo a more recent reconnection',async()=>{
  const f=fixture();let finish;
  f.mail.checkHealth=()=>new Promise(resolve=>{finish=resolve;});
  const pending=f.monitored.checkHealth();await f.monitored.connect('fake');
  finish({state:'reconnect_required'});await pending;
  assert.equal(f.root().mailHealth.state,'healthy');assert.equal(f.logs.some(e=>e.state==='reconnect_required'),false);
});
test('send failures report immediate health and preserve uncertainty without retrying Gmail',async()=>{
  const f=fixture();f.set('reconnect_required');await assert.rejects(f.monitored.send({}),e=>e.uncertain===true);
  assert.equal(f.logs[0].state,'reconnect_required');assert.equal(f.logs[0].source,'send');
  f.set('healthy');assert.equal(await f.monitored.send({}),'accepted');assert.equal(f.logs[1].event,'mail_recovered');
});

test('alert templates require an explicit channel and deduplicate across both services',async()=>{
  const {mailAlertPolicies}=await import('../scripts/mail-alert-policies.js');
  assert.throws(()=>mailAlertPolicies());assert.throws(()=>mailAlertPolicies('mar@incomplete'));
  const policies=mailAlertPolicies('projects/gestion-alumnos-fp-zgz/notificationChannels/fake');
  assert.equal(policies.length,6);
  for(const policy of policies.slice(0,3)){assert.equal(policy.alertStrategy.notificationRateLimit.period,'3600s');assert.match(policy.conditions[0].conditionMatchedLog.filter,/student-manager-portal/);assert.equal(policy.notificationChannels.length,1);}
  assert.ok(policies.every(p=>p.enabled===false));
  assert.match(policies[3].conditions[0].conditionPrometheusQueryLanguage.query,/absent_over_time/);
  assert.match(policies[3].conditions[0].conditionPrometheusQueryLanguage.query,/\[8d\]/);
  assert.equal(policies[4].conditions[0].conditionThreshold.thresholdValue,0);
  assert.match(policies[5].conditions[0].conditionMatchedLog.filter,/student-manager-mail-health-weekly/);
  assert.match(policies[0].documentation.content,/Configuración → Correo/);
  assert.match(policies[0].documentation.content,/thepowerfpzaragoza@thepower.education/);
});

test('real Gmail adapter propagates invalid_grant as a definite, monitored failure',async()=>{
  let requests=0;
  const mail=createGmail({projectId:'fake',origin:'https://school.test',sender:'sender@example.com',enabled:true,
    secrets:{read:async name=>name.endsWith('oauth')?{client_id:'client',client_secret:'SECRET'}:{sender:'sender@example.com',clientId:'client',refresh_token:'SECRET'}},
    clientFactory:()=>({setCredentials:()=>{},request:async()=>{requests++;throw {response:{status:400,data:{error:'invalid_grant',error_description:'SECRET'}}};}})});
  await assert.rejects(mail.send({to:'family@example.com',subject:'Fake',text:'Fictitious'}),e=>{
    assert.equal(e.mailHealth,'reconnect_required');assert.equal(e.uncertain,false);assert.match(e.message,/Vuelve a conectar/);assert.doesNotMatch(e.message,/SECRET/);return true;
  });
  assert.equal(requests,1);
});
