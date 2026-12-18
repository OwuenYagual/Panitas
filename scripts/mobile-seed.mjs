import {connectMobile} from './mobile-cdp.mjs';
import {fixture} from './mobile-fixtures.mjs';
const count=Number(process.argv[2]??6);
const c=await connectMobile();
try{
 const route=await c.evaluate(`(${fixture.toString()})(${count})`);
 await c.send('Page.navigate',{url:'http://localhost:4201'+route});
 for(let attempt=0;attempt<40;attempt++){
  try{if(await c.evaluate(`document.querySelectorAll('[data-person-id]').length===${count}`))break;}catch{}
  await new Promise(resolve=>setTimeout(resolve,100));
 }
 console.log(JSON.stringify(await c.evaluate(`({width:innerWidth,height:innerHeight,participants:document.querySelectorAll('[data-person-id]').length,overflow:document.documentElement.scrollWidth>innerWidth})`)));
 await c.screenshot(`specs/002-configurar-pesos-reparto/mobile/seed-${count}.png`);
}finally{c.close();}
