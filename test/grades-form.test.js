import test from 'node:test';import assert from 'node:assert/strict';import{readFileSync}from'node:fs';import{parse}from'acorn';import{JSDOM}from'jsdom';
const script=readFileSync('index.html','utf8').match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const ast=parse(script,{ecmaVersion:'latest',sourceType:'module'});
function actual(name){const node=ast.body.find(n=>n.type==='FunctionDeclaration'&&n.id.name===name||n.type==='ExpressionStatement'&&n.expression.type==='AssignmentExpression'&&n.expression.left.object?.name==='window'&&n.expression.left.property?.name===name);assert.ok(node,name);return script.slice(node.start,node.end);}
const FUNCS=['rubEsc','mediaDe','round1','opcionesRedondeo','gcClass','calTexto','nClass','puedeCalificar','vistaNotasActual','pintarAvisoNotas','marcarNotasSinGuardar','cambiarVistaNotas','renderNotas','textoNotaRA','inputNotaRA','pintarNotaRA','updModRA','updRANota','resetRANota','finRANota','redondearNota','updMed','saveNotas'];
// user: 'director' | 'profesor'. Plain module "Math" (teacher p1), RA module "Lab" (teacher p1), RA module "Art" (teacher p2).
function fixture(user='director',{ras=['RA1','RA2'],notas={}}={}){
  const dom=new JSDOM(`<body><span id="notasPendiente"></span><select id="notaAlSel"><option value="a1">A</option><option value="a2">B</option></select><select id="notaEvaSel"><option value="1">1</option><option value="2">2</option></select><div id="notaEvaInfo"></div><table><tbody id="tbNotas" oninput="marcarNotasSinGuardar()"></tbody></table><div id="notaMedia"></div></body>`,{runScripts:'dangerously'});const w=dom.window;
  w.__saved=[];w.__confirm=true;w.alert=()=>{};w.confirm=()=>w.__confirm;
  w.eval(`var DB={alumnos:{a1:{id:'a1',grupo:'G'},a2:{id:'a2',grupo:'G'}},notas:${JSON.stringify(notas)},notasRA:{},asignaciones:{G:{profesores:{Math:'p1',Lab:'p1',Art:'p2'}}}};
    var cu=${JSON.stringify(user==='director'?{id:'d1',roles:['director']}:{id:'p1',roles:['profesor'],materias:['Math','Art']})};
    function hasRole(u,r){return (u?.roles||[]).includes(r);} function isDirector(u){return hasRole(u,'director');} function isTutor(u){return hasRole(u,'tutor');} function isProfesor(u){return hasRole(u,'profesor');}
    function safeKey(s){return String(s).replace(/[.#$/\\[\\]]/g,'_');} function asigDeGrupo(){return ['Math','Lab','Art'];}
    function getNotas(aid,eva){return DB.notas[aid]?.[eva]||{};} function evaAbierta(){return true;} function getEvaFechas(){return {};} function fmtFecha(f){return f;}
    function getRubCfg(){return null;} function getRAs(m){return m==='Math'?[]:${JSON.stringify(ras)};} function tareasEvaluacion(){return [];} function mediaTareas(){return {media:null,n:0,total:0};} function profDeAsig(){return '—';}
    var db={}; function ref(){return '/';} async function update(_r,u){__saved.push(u); for(const [k,v] of Object.entries(u)){const p=k.split('/');let n=DB;for(const x of p.slice(0,-1)) n=n[x]=n[x]||{}; n[p.at(-1)]=v;} renderNotas();}
    let notasBorrador=null;\n`+FUNCS.map(actual).join('\n'));
  const tb=w.document.getElementById('tbNotas');
  const type=(inp,value)=>{inp.value=String(value);inp.dispatchEvent(new w.Event('input',{bubbles:true}));};
  return{w,tb,type,q:s=>tb.querySelector(s),qa:s=>[...tb.querySelectorAll(s)],close:()=>w.close()};
}
test('typed grades survive background refreshes until they are saved together',async()=>{
  const f=fixture();f.w.renderNotas();
  assert.equal(f.w.document.getElementById('notasPendiente').style.display,'none');
  f.type(f.q('input.ginput[data-mk="Math"]'),7.5);
  f.qa('.ra-input').filter(i=>i.dataset.mat==='Lab').forEach((i,n)=>f.type(i,n?7:6));
  for(let i=0;i<3;i++) f.w.renderNotas(); // what the 15-second sync does
  assert.equal(f.q('input.ginput[data-mk="Math"]').value,'7.5');
  assert.deepEqual(f.qa('.ra-input').filter(i=>i.dataset.mat==='Lab').map(i=>i.value),['6','7']);
  assert.equal(f.w.document.getElementById('notasPendiente').style.display,'');
  await f.w.saveNotas();
  const u=f.w.__saved.at(-1);
  assert.equal(u['notas/a1/1/Math'],7.5);assert.equal(u['notas/a1/1/Lab'],6.5);
  assert.equal(u['notasRA/a1/1/Lab/0'],6);assert.equal(u['notasRA/a1/1/Lab/1'],7);
  assert.equal(f.w.document.getElementById('notasPendiente').style.display,'none');
  f.close();
});
test('switching pupil with unsaved grades asks first and keeps the draft when cancelled',()=>{
  const f=fixture();f.w.renderNotas();
  f.type(f.q('input.ginput[data-mk="Math"]'),9);
  f.w.__confirm=false;f.w.document.getElementById('notaAlSel').value='a2';f.w.cambiarVistaNotas();
  assert.equal(f.w.document.getElementById('notaAlSel').value,'a1');assert.equal(f.q('input.ginput[data-mk="Math"]').value,'9');
  f.w.__confirm=true;f.w.document.getElementById('notaAlSel').value='a2';f.w.cambiarVistaNotas();
  assert.equal(f.q('input.ginput[data-mk="Math"]').value,'');
  f.close();
});
test('the RA average can be rounded, is saved as the module grade and stays manual after reload',async()=>{
  const f=fixture();f.w.renderNotas();
  const ras=()=>f.qa('.ra-input').filter(i=>i.dataset.mat==='Lab');
  f.type(ras()[0],6);f.type(ras()[1],7);
  const nota=()=>f.q('input[data-ranota][data-mk="Lab"]');
  assert.equal(nota().value,'6.5');
  nota().closest('td').querySelector('button[onclick^="redondearNota"]').click();
  assert.equal(nota().value,'6.5','with ,5 the teacher chooses');
  nota().closest('td').querySelector('.redondeo-opciones button[data-nota="7"]').click();
  assert.equal(nota().value,'7');assert.equal(nota().dataset.manual,'1');
  assert.equal(nota().closest('td').querySelector('.redondeo-opciones'),null);
  assert.match(nota().closest('td').querySelector('.ra-formula').textContent,/media de RA: 6\.5/);
  f.type(ras()[0],5); // changing an RA keeps the manual rounding
  assert.equal(nota().value,'7');
  await f.w.saveNotas();
  assert.equal(f.w.__saved.at(-1)['notas/a1/1/Lab'],7);
  assert.equal(nota().value,'7');assert.equal(nota().dataset.manual,'1');assert.equal(nota().dataset.auto,'6');
  nota().closest('td').querySelector('.ra-reset').click();
  assert.equal(nota().value,'6');
  f.close();
});
test('a teacher edits only the modules the server lets them grade, so saving and rounding are accepted',async()=>{
  const f=fixture('profesor',{notas:{a1:{1:{Art:8}}}});f.w.renderNotas();
  assert.ok(f.q('input.ginput[data-mk="Math"]'));assert.ok(f.q('input[data-ranota][data-mk="Lab"]'));
  assert.equal(f.q('input[data-ranota][data-mk="Art"]'),null,'Art is assigned to another teacher even if listed in materias');
  f.qa('.ra-input').filter(i=>i.dataset.mat==='Lab').forEach((i,n)=>f.type(i,n?8:7));
  f.q('input[data-ranota][data-mk="Lab"]').closest('td').querySelector('button[onclick^="redondearNota"]').click();
  f.q('input[data-ranota][data-mk="Lab"]').closest('td').querySelector('.redondeo-opciones button[data-nota="8"]').click();
  await f.w.saveNotas();
  const keys=Object.keys(f.w.__saved.at(-1));
  assert.ok(keys.every(k=>!k.includes('/Art')),'never writes another teacher\'s module: '+keys.join(', '));
  assert.equal(f.w.__saved.at(-1)['notas/a1/1/Lab'],8);
  f.close();
});
test('rounding: up to ,4 stays, from ,6 goes up a point, ,5 lets the teacher keep it or raise it',()=>{
  const f=fixture();
  const r=v=>JSON.stringify(f.w.opcionesRedondeo(v));
  assert.equal(r(8.4),'[8]');assert.equal(r(8.1),'[8]');assert.equal(r(8.6),'[9]');assert.equal(r(8.9),'[9]');
  assert.equal(r(8.5),'[9,8]');assert.equal(r(8.45),'[9,8]','uses the one-decimal grade shown');assert.equal(r(9.96),'[10]');
  assert.equal(r(8),'[8]');assert.equal(r(10),'[10]');assert.equal(r(0.5),'[1,0]');
  f.w.renderNotas();
  const ras=()=>f.qa('.ra-input').filter(i=>i.dataset.mat==='Lab'), nota=()=>f.q('input[data-ranota][data-mk="Lab"]');
  const redondear=()=>nota().closest('td').querySelector('button[onclick^="redondearNota"]').click();
  f.type(ras()[0],8);f.type(ras()[1],8.8); // 8.4
  redondear();assert.equal(nota().value,'8');
  f.w.resetRANota(nota());f.type(ras()[1],9.2); // 8.6
  redondear();assert.equal(nota().value,'9');
  f.w.resetRANota(nota());f.type(ras()[1],9); // 8.5
  redondear();nota().closest('td').querySelector('.redondeo-opciones button[data-nota="8"]').click();
  assert.equal(nota().value,'8');assert.equal(nota().dataset.manual,'1');
  f.close();
});
