import fs from 'node:fs/promises';
import path from 'node:path';
export async function connectMobile(){
 const targets=await(await fetch('http://127.0.0.1:9223/json/list')).json();
 const matches=targets.filter(t=>{try{return t.type==='page'&&t.url==='http://localhost:4201/party/93000000-0000-4000-8000-000000000001';}catch{return false;}});
 if(matches.length!==1)throw new Error(`Expected one isolated Panitas test tab; found ${matches.length}`);
 return connectTarget(matches[0]);
}
export async function connectTarget(target){
 const ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
 let id=0;const pending=new Map();
 ws.addEventListener('message',event=>{const msg=JSON.parse(event.data);const entry=pending.get(msg.id);if(!entry)return;pending.delete(msg.id);clearTimeout(entry.timer);msg.error?entry.reject(new Error(JSON.stringify(msg.error))):entry.resolve(msg.result);});
 const send=(method,params={})=>new Promise((resolve,reject)=>{const current=++id;const timer=setTimeout(()=>{pending.delete(current);reject(new Error(`Timed out: ${method}`));},15000);pending.set(current,{resolve,reject,timer});ws.send(JSON.stringify({id:current,method,params}));});
 const evaluate=async(expression)=>{const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text+': '+(result.exceptionDetails.exception?.description??''));return result.result.value;};
 const screenshot=async(file)=>{const data=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,Buffer.from(data.data,'base64'));return file;};
 return {send,evaluate,screenshot,close:()=>ws.close()};
}
const isMain=process.argv[1]&&path.resolve(process.argv[1])===path.resolve(new URL(import.meta.url).pathname.replace(/^\/(\w:)/,'$1'));
if(isMain){const c=await connectMobile();console.log(JSON.stringify(await c.evaluate('({title:document.title,url:location.origin,viewport:{width:innerWidth,height:innerHeight,dpr:devicePixelRatio},text:document.body.innerText.slice(0,500)})')));c.close();}
