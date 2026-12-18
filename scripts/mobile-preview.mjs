// Local-only acceptance preview: production assets, isolated demo configuration.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../dist/panitas/browser');
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.ico':'image/x-icon','.webmanifest':'application/manifest+json'};
http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost:4201');
 res.setHeader('Cache-Control','no-store');
 if(url.pathname==='/runtime-config.js'){res.setHeader('Content-Type','text/javascript');res.end('window.PANITAS_CONFIG={supabaseUrl:"",supabaseAnonKey:""};');return;}
 const candidate=path.resolve(root,'.'+decodeURIComponent(url.pathname));
 if(candidate!==root&&!candidate.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
 const file=fs.existsSync(candidate)&&fs.statSync(candidate).isFile()?candidate:path.join(root,'index.html');
 res.setHeader('Content-Type',types[path.extname(file)]??'application/octet-stream');fs.createReadStream(file).pipe(res);
}).listen(4201,'127.0.0.1',()=>console.log('Isolated mobile preview: http://localhost:4201'));
