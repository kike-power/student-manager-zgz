// Explicit Cloud Run Job entry point. Never send a message or print credentials.
import {createGmail} from './gmail.js';
import {createStore} from './store.js';
import {createMonitoredMail} from './mail-health.js';
try {
  if(!process.env.MAIL_SENDER||!process.env.PUBLIC_ORIGIN)throw new Error('Missing configuration');
  const store=createStore({projectId:process.env.GOOGLE_CLOUD_PROJECT,databaseURL:process.env.FIREBASE_DATABASE_URL});
  const mail=createMonitoredMail({store,mail:createGmail({projectId:process.env.GOOGLE_CLOUD_PROJECT,origin:process.env.PUBLIC_ORIGIN,sender:process.env.MAIL_SENDER})});
  const result=await mail.checkHealth();
  console.log(JSON.stringify({severity:'INFO',event:'mail_probe_completed',state:result.state}));
  process.exit(result.state==='healthy'?0:1);
} catch {
  console.error(JSON.stringify({severity:'ERROR',event:'mail_monitor_error',state:'probe_failed'}));
  process.exit(1);
}
