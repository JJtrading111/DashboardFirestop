import {fileURLToPath} from 'node:url';
import {readdir} from 'node:fs/promises';

const root=new URL('../public/',import.meta.url);
const assets=new Set(await readdir(root));

// Keep browser fixtures offline and serve the same module graph as the dashboard.
export function servePublicAsset(route,pathname){
 const name=pathname==='/'?'index.html':pathname.slice(1);
 if(!assets.has(name))return route.fulfill({status:404,body:'Not found'});
 return route.fulfill({path:fileURLToPath(new URL(name,root)),...(name.endsWith('.mjs')?{contentType:'text/javascript'}:{})});
}
