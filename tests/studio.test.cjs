const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const D=require('../web/data.js');
const P=require('../web/progress.js');
const root=path.resolve(__dirname,'..');
const catalog=JSON.parse(fs.readFileSync(path.join(root,'content/catalog.json'))).collections;
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const wait=()=>new Promise(r=>setImmediate(r));
async function setup(hash=''){
 const dom=new JSDOM(read('web/index.html'),{url:'https://studio.example/'+hash,runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window;w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};
 w.fetch=async p=>({ok:true,json:async()=>JSON.parse(read(p))});
 for(const f of ['marked.umd.js','data.js','markdown.js','progress.js','app.js'])w.eval(read('web/'+f));
 await wait();return dom;
}
test('all courses preserve hierarchy, slide identifiers and valid assessments',()=>{
 let lessons=0,slides=0,quizzes=0,questions=0;
 for(const e of catalog.filter(e=>e.status==='ready')){
  const c=JSON.parse(read(e.course)),items=D.allLessons(c),ids=items.map(i=>i.node.id);
  assert.equal(ids.length,new Set(ids).size,e.slug);
  for(const {node:n} of items){if(n.type==='slides'){lessons++;slides+=n.slides.length;assert.equal(new Set(n.slides.map(s=>s.id)).size,n.slides.length);for(const s of n.slides){assert.equal(typeof s.body,'string');assert.equal(typeof s.title,'string');}}else{quizzes++;questions+=n.questions.length;assert.equal(D.scoreQuiz(n.questions,n.questions.map(q=>q.answer)).score,100);}}
 }
 assert.deepEqual({lessons,slides,quizzes,questions},{lessons:1697,slides:11237,quizzes:127,questions:647});
 assert.equal(catalog.filter(e=>e.status==='empty').length,2);
 assert.equal(catalog[0].title,'TypeScript');
});
test('quiz scoring rejects unanswered questions and honors thresholds',()=>{
 const q=[{options:['A','B'],answer:1},{options:['A','B'],answer:0}];
 assert.throws(()=>D.scoreQuiz(q,[]));assert.throws(()=>D.scoreQuiz(q,[1,NaN]));assert.equal(D.scoreQuiz(q,[1,1],80).passed,false);assert.equal(D.scoreQuiz(q,[1,1],50).passed,true);
});
test('notes and completion are isolated by course and backups merge safely',()=>{
 let raw;const storage={getItem(){return raw;},setItem(k,v){raw=v;}};const p=P.create(storage);
 p.record('course-a','start').notes='Private note';p.record('course-a','start').completed=true;p.save();
 assert.equal(p.record('course-b','start').notes,'');const restored=P.create(storage);assert.equal(restored.record('course-a','start').notes,'Private note');
 assert.throws(()=>restored.import({schemaVersion:99}));
 restored.import({schemaVersion:1,courses:{'course-b':{records:{start:{notes:'Second course'}}}}});assert.equal(restored.record('course-a','start').notes,'Private note');assert.equal(restored.record('course-b','start').notes,'Second course');
 const attack=JSON.parse('{"schemaVersion":1,"courses":{"__proto__":{"records":{"__proto__":{"notes":"x"}}}}}');restored.import(attack);assert.equal({}.notes,undefined);
 let message='';const denied=P.create({getItem(){return null;},setItem(){throw Error();}},m=>message=m);denied.record('a','b').notes='Still exportable';assert.equal(denied.save(),false);assert.match(message,/backup/);assert.match(denied.export(),/Still exportable/);
});
test('completion is gated on all slides; notes survive navigation and reload',async()=>{
 const dom=await setup('#course=clean-code&lesson=ch02-overview&slide=1'),w=dom.window,$=id=>w.document.getElementById(id);
 assert.equal($('slide-title').textContent,'What you will learn');assert.equal($('complete').disabled,true);$('notes').value='My observation';$('notes').dispatchEvent(new w.Event('input'));
 $('next').click();assert.equal($('complete').disabled,false);$('complete').click();assert.equal($('complete').textContent,'Lesson complete');
 assert.match(w.localStorage.getItem(P.KEY),/My observation/);$('previous').click();assert.equal($('notes').value,'My observation');assert.equal($('previous').disabled,true);dom.window.close();
});
test('nested navigation, search, deep links and empty collections work',async()=>{
 const dom=await setup('#course=clean-code&lesson=ch02-overview'),w=dom.window,$=id=>w.document.getElementById(id);
 const c=JSON.parse(read('content/courses/clean-code.json'));const nested=D.allLessons(c).find(i=>i.parents.length>1&&i.node.type==='slides');assert.ok(nested);
 $('lesson-search').value=nested.node.title;$('lesson-search').dispatchEvent(new w.Event('input'));assert.ok($('tree').textContent.includes(nested.node.title));
 w.document.querySelector('[data-node="'+nested.node.id+'"]').click();assert.equal($('detail-title').textContent,nested.node.title);assert.ok(w.location.hash.includes(encodeURIComponent(nested.node.id)));
 $('course').value='learning-design';$('course').dispatchEvent(new w.Event('change'));await wait();assert.match($('loading').textContent,/no lessons yet/);assert.equal($('learner').hidden,true);
 $('course').value='nextjs';$('course').dispatchEvent(new w.Event('change'));await wait();assert.equal($('learner').hidden,false);assert.match($('sidebar-info').textContent,/503 lessons/);dom.window.close();
});
test('quiz answers produce scored feedback and save attempts',async()=>{
 const e=catalog.find(e=>e.slug==='json'),c=JSON.parse(read(e.course)),quiz=D.allLessons(c).find(i=>i.node.type==='quiz').node;
 const dom=await setup('#course=json&lesson='+quiz.id),w=dom.window,$=id=>w.document.getElementById(id);assert.equal($('quiz-panel').hidden,false);
 quiz.questions.forEach((q,i)=>{w.document.querySelector(`input[name="question-${i}"][value="${q.answer}"]`).checked=true;});$('quiz-form').dispatchEvent(new w.Event('submit',{cancelable:true}));
 assert.match($('quiz-result').textContent,/100%/);assert.match($('quiz-result').textContent,/Correct answer/);assert.match($('completion-hint').textContent,/passed/);assert.equal(JSON.parse(w.localStorage.getItem(P.KEY)).courses[c.id].records[quiz.id].attempts.length,1);dom.window.close();
});
test('markdown rejects scripts, event handlers and unsafe links; preserves code and packaged figures',async()=>{
 const dom=await setup(),w=dom.window,e=catalog.find(e=>e.slug==='clean-code'),box=w.document.createElement('div');
 box.append(w.LSMarkdown('<script>alert(1)</script>\n\n[unsafe](javascript:alert(1))\n\n![x](https://evil.example/pixel.png)\n\n```js\nconst x = "<img onerror=bad>";\n```\n\n![Figure](assets/figures/pdf-035-1.png)',e));
 assert.equal(box.querySelector('script'),null);assert.equal(box.querySelector('[onerror]'),null);assert.equal(box.querySelector('a[href^="javascript:"]'),null);assert.equal(box.querySelectorAll('img').length,1);assert.match(box.querySelector('img').src,/content\/assets\/clean-code-lms\/assets\/figures/);assert.match(box.querySelector('code').textContent,/<img onerror=bad>/);
 // Source content from every collection passes through the safe renderer.
 for(const entry of catalog.filter(e=>e.status==='ready')){const c=JSON.parse(read(entry.course));for(const {node} of D.allLessons(c).filter(i=>i.node.type==='slides').filter((_,i)=>i%17===0)){for(const s of node.slides){box.replaceChildren(w.LSMarkdown(s.body,entry));assert.equal(box.querySelector('script,iframe,object,[onclick],[onerror]'),null);}}}dom.window.close();
});
test('course fetch races cannot replace a newer collection',async()=>{
 const dom=await setup(),w=dom.window,$=id=>w.document.getElementById(id);let resolveReact;w.fetch=async p=>p.includes('/react.json')?new Promise(r=>resolveReact=()=>r({ok:true,json:async()=>JSON.parse(read(p))})):{ok:true,json:async()=>JSON.parse(read(p))};
 $('course').value='react';$('course').dispatchEvent(new w.Event('change'));$('course').value='json';$('course').dispatchEvent(new w.Event('change'));await wait();resolveReact();await wait();assert.match($('breadcrumb').textContent,/JSON/);assert.equal($('course').value,'json');dom.window.close();
});
