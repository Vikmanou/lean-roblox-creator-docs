const fs=require('fs'),path=require('path'),yaml=require(process.env.JS_YAML || 'js-yaml');const R=(process.argv[2] || 'vendor/creator-docs') + '/content/';const C=R+'en-us/';
const walk=d=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(d,e.name)):[path.join(d,e.name).split(path.sep).join('/')]);
const navs=walk(R+'common/navigation').filter(f=>/\.ya?ml$/.test(f));const tg=new Set();let entries=0;const missing=[];
const norm=p=>p.replace(/^\/(docs\/)?(en-us\/)?/,'').replace(/[#?].*$/,'').replace(/\/$/,'');
const exists=p=>[p+'.md',p+'/index.md',p,p+'.yaml'].some(x=>x&&fs.existsSync(C+x));
for(const f of navs){const d=yaml.load(fs.readFileSync(f,'utf8'));const v=o=>{if(Array.isArray(o))o.forEach(v);else if(o&&typeof o==='object'){for(const [k,x] of Object.entries(o)){if(k==='path'&&typeof x==='string'&&!/^https?:/.test(x)){entries++;const p=norm(x);tg.add(p);if(!exists(p))missing.push(f.split('navigation/')[1]+': '+x)}else v(x)}}};v(d)}
const md=walk(C).filter(f=>f.endsWith('.md')).map(f=>f.slice(C.length));
const orphan=md.filter(p=>!/^(includes|reference|assets)\//.test(p)).filter(p=>!tg.has(p.replace(/\.md$/,'').replace(/\/index$/,'')));
console.log({navFiles:navs.length,entries,navMissing:missing.length,orphanPages:orphan.length});console.log('missing ex',missing.slice(0,6));console.log('orphan ex',orphan.slice(0,10));
let pn=0;const pnBad=[];for(const p of md){const s=fs.readFileSync(C+p,'utf8');const fm=s.match(/^---\r?\n([\s\S]*?)\r?\n---/);if(!fm)continue;let o={};try{o=yaml.load(fm[1])||{}}catch(e){continue}for(const k of ['prev','next']){if(typeof o[k]!=='string')continue;pn++;const t=o[k].startsWith('/')?norm(o[k]):norm(path.posix.join(path.posix.dirname(p),o[k]));if(!exists(t))pnBad.push(p+' '+k+'='+o[k])}}
console.log({prevNextLinks:pn,prevNextBroken:pnBad.length},pnBad.slice(0,5));
