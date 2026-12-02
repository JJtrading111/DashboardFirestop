import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {join,extname} from 'node:path';
import {handleApi} from '../db/api.mjs';
import {sqliteDB} from './sqlite.mjs';
import {memoryBucket} from './documents-bucket.mjs';
const {db}=sqliteDB(process.env.MSGROUP_DB||':memory:');
const bucket=memoryBucket();
const mime={'.js':'text/javascript','.css':'text/css','.html':'text/html','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png'};
const port=Number(process.env.PORT||4173);
const origin='http://127.0.0.1:'+port;
const server=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,origin);
    if(url.pathname.startsWith('/api/')){
      const chunks=[];
      for await(const chunk of req)chunks.push(chunk);
      const request=new Request(url,{method:req.method,headers:req.headers,body:chunks.length?Buffer.concat(chunks):undefined});
      const response=await handleApi(request,{DB:db,BUCKET:bucket,DEMO_MODE:'1',LOCAL_PREVIEW:'1',APP_URL:origin});
      res.writeHead(response.status,Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    const path=url.pathname==='/'?'/index.html':url.pathname;
    const data=await readFile(join('public',path));
    res.writeHead(200,{'content-type':(mime[extname(path)]||'application/octet-stream'),'cache-control':'no-cache'});
    res.end(data);
  }catch(error){res.writeHead(error.code==='ENOENT'?404:500);res.end('Pagina niet beschikbaar.');}
});
server.listen(port,'127.0.0.1',()=>console.log(origin));
