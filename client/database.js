let snapshot = null;
const subscribers = new Set();
let timer = null;
let retryAt = 0;
function rateLimitError() {
  const seconds=Math.max(1,Math.ceil((retryAt-Date.now())/1000));
  return Object.assign(new Error(`Demasiadas peticiones. Espera ${seconds} segundos antes de volver a intentarlo.`),{status:429,retryAfter:seconds});
}
function checkRateLimit(response) {
  if(response.status!==429)return;
  const header=response.headers.get('Retry-After');
  const seconds=header?.trim() ? Number(header) : NaN;
  const until=Number.isFinite(seconds) ? Date.now()+Math.max(1,seconds)*1000 : Date.parse(header);
  retryAt=Math.max(retryAt,Number.isFinite(until)&&until>Date.now()?until:Date.now()+60000);
  throw rateLimitError();
}
export async function api(url, {method='GET',body} = {}) {
  if(Date.now()<retryAt)throw rateLimitError();
  const response=await fetch(url,{method,credentials:'same-origin',cache:'no-store',headers:method==='GET' ? {} : {'Content-Type':'application/json','X-Requested-With':'student-manager'},...(body===undefined ? {} : {body:JSON.stringify(body)})});
  checkRateLimit(response);
  let data;
  try {data=await response.json();} catch {
    const message=response.status===401 || response.redirected
      ? 'La sesión de Google ha caducado. Recarga la página.'
      : 'El servidor no ha devuelto una respuesta válida. Vuelve a intentarlo más tarde.';
    throw Object.assign(new Error(message),{status:response.status});
  }
  if (!response.ok) {
    if ((response.status===401 || response.status===403) && method==='GET') window.dispatchEvent(new CustomEvent('access-ended',{detail:data.error}));
    throw new Error(data.error || 'No se ha podido completar la operación.');
  }
  return data;
}
export async function downloadFile(path,name,{quarantine=false}={}) {
  if(Date.now()<retryAt)throw rateLimitError();
  const response=await fetch('/api/files?path='+encodeURIComponent(path)+(quarantine?'&quarantine=1':''),{credentials:'same-origin',cache:'no-store'});
  checkRateLimit(response);
  if(!response.ok) {
    let message='No se ha podido descargar el archivo.';
    try{message=(await response.json()).error || message;}catch{}
    if(response.status===401 || response.status===403) window.dispatchEvent(new CustomEvent('access-ended',{detail:message}));
    throw new Error(message);
  }
  const url=URL.createObjectURL(await response.blob());
  const link=document.createElement('a');link.href=url;link.download=name || 'archivo';link.rel='noopener';document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
export const db = {};
export const ref = (_db,path) => String(path);
const result = value => ({val:() => value,exists:() => value!==null && value!==undefined});
const valueAt = path => path==='/' ? snapshot : path.split('/').filter(Boolean).reduce((node,key)=>node?.[key],snapshot) ?? null;
export async function get(path) {return result((await api('/api/database?path='+encodeURIComponent(path))).value);}
export async function sync() {
  snapshot=(await api('/api/database?path=%2F')).value || {};
  for (const entry of subscribers) entry.callback(result(valueAt(entry.path)));
}
async function write(path,op,value) {
  await api('/api/database',{method:'POST',body:{path,op,...(value===undefined ? {} : {value})}});
  await sync();
}
export const set = (path,value) => write(path,'set',value);
export const update = (path,value) => write(path,'update',value);
export const remove = path => write(path,'remove');
export const serverTimestamp = () => Date.now();
export function onValue(path,callback,error) {
  const entry={path,callback,error}; subscribers.add(entry);
  if (snapshot) callback(result(valueAt(path)));
  if (!timer) timer=setInterval(() => sync().catch(e => {for (const s of subscribers) s.error?.(e);}),15000);
  return () => {subscribers.delete(entry); if (!subscribers.size) {clearInterval(timer);timer=null;snapshot=null;}};
}
export function stopSync() {subscribers.clear();clearInterval(timer);timer=null;snapshot=null;}
