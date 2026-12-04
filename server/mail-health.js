// Cloud Monitoring consumes only these sanitized events; never log provider errors.
export function classifyMailError(error) {
  const code=error.response?.data?.error;
  if(['invalid_grant','admin_policy_enforced'].includes(code))return 'reconnect_required';
  if(['invalid_client','unauthorized_client','deleted_client'].includes(code))return 'configuration_error';
  if(error.response?.status===401)return 'reconnect_required';
  // 403 can mean quota, disabled API or policy: it is not proof of revocation.
  if(error.response?.status===403)return 'permission_error';
  return 'transient_error';
}
export function createMonitoredMail({mail,store,now=Date.now,log=entry=>console.log(JSON.stringify(entry))}) {
  async function observe(state,startedAt,source) {
    let recovered=false,accepted=false;
    try {
      await store.transaction(root=>{
        recovered=false;accepted=false;
        const previous=root.mailHealth;
        if(previous?.startedAt>startedAt)return root;
        recovered=state==='healthy'&&!!previous&&previous.state!=='healthy';accepted=true;
        root.mailHealth={state,startedAt,checkedAt:now(),source};return root;
      });
    } catch {
      log({severity:'ERROR',event:'mail_monitor_error',state:'storage_error'});
      // Still emit the failure if persistence is unavailable. Never change send outcome.
      accepted=state!=='healthy';
    }
    if(accepted)log({severity:state==='healthy'?'INFO':'ERROR',event:recovered?'mail_recovered':'mail_health',state,source});
  }
  return {
    ...mail,
    async status() {
      const status=await mail.status(),root=await store.read();
      return {...status,health:root.mailHealth||null};
    },
    async send(message) {
      const startedAt=now();
      try {const id=await mail.send(message);await observe('healthy',startedAt,'send');return id;}
      catch(error) {if(error.mailHealth)await observe(error.mailHealth,startedAt,'send');throw error;}
    },
    async connect(...args) {
      const startedAt=now();await mail.connect(...args);await observe('healthy',startedAt,'connect');
    },
    async checkHealth() {
      const startedAt=now();
      let result;
      try {result=await mail.checkHealth();}catch {result={state:'configuration_error'};}
      await observe(result.state,startedAt,'probe');return result;
    }
  };
}
