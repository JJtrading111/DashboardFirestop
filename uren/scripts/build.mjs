import {mkdir,readFile,writeFile,readdir,copyFile} from 'node:fs/promises';
import {extname,join,relative} from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

const require=createRequire(import.meta.url);

const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
const assets={};
for(const file of await readdir('public',{recursive:true,withFileTypes:true})){
  if(!file.isFile())continue;
  const local=join(file.parentPath,file.name);
  const path='/'+relative('public',local);
  if(mime[extname(path)])assets[path==='/index.html'?'/':path]={type:mime[extname(path)],base64:(await readFile(local)).toString('base64')};
}
const modules=['core','auth','admin','documents','agreement-pdf','agreements','planning','clock','travel','review','formats','reports','jobs','api'];
const sources=await Promise.all(modules.map(name=>readFile('db/'+name+'.mjs','utf8')));
const source=sources.map(code=>code.replace(/^import .* from ['"]\.\/.*['"];\n/gm,'').replace(/^export /gm,'')).join('\n\n');
await mkdir('dist/server',{recursive:true});
await mkdir('dist/.openai',{recursive:true});
await copyFile('.openai/hosting.json','dist/.openai/hosting.json');
async function inlineLibrary(name,path){
  const code=await readFile(require.resolve(path),'utf8');
  return 'const '+name+'=(()=>{const exports={},module={exports};\n'+code+'\nreturn module.exports;})();\n';
}
const dependencies=[
  await inlineLibrary('pdfLibrary','pdf-lib/dist/pdf-lib.min.js'),
  await inlineLibrary('agreementFontkit','@pdf-lib/fontkit/dist/fontkit.umd.min.js')
];
for(const [name,path] of [['builtInAgreement','flameworks-overeenkomst.pdf'],['agreementFont','NotoSans-Regular.ttf']]){
  const base64=(await readFile('templates/'+path)).toString('base64');
  dependencies.push('const '+name+'=Uint8Array.from(atob('+JSON.stringify(base64)+'),c=>c.charCodeAt(0));\n');
}
await writeFile('dist/server/index.js',dependencies.join('')+source+'\nconst assets='+JSON.stringify(assets)+';\n'+await readFile('scripts/worker.txt','utf8'));
assert.equal(typeof(await import('../dist/server/index.js')).default.fetch,'function');
