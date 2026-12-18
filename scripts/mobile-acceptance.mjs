import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { connectMobile } from './mobile-cdp.mjs';
import { fixture } from './mobile-fixtures.mjs';

const c = await connectMobile();
const results = [];
const pause = (ms = 180) => new Promise(resolve => setTimeout(resolve, ms));
const check = (name, value) => { assert.ok(value, name); results.push({ name, pass: true }); console.log(`PASS ${name}`); };
async function seed(count) {
  const route = await c.evaluate(`(${fixture.toString()})(${count})`);
  await c.send('Page.navigate', { url: 'http://localhost:4201' + route });
  for (let i = 0; i < 60; i++) {
    await pause(100);
    try { if (await c.evaluate(`document.querySelectorAll('[data-person-id]').length===${count}`)) return; } catch {}
  }
  throw new Error('Fixture did not render');
}
async function point(selector, index = 0) {
  await c.evaluate(`document.querySelectorAll(${JSON.stringify(selector)})[${index}].scrollIntoView({block:'center'})`);
  await pause();
  return c.evaluate(`(()=>{const e=document.querySelectorAll(${JSON.stringify(selector)})[${index}],r=e.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;return {x,y,visible:e.contains(document.elementFromPoint(x,y))};})()`);
}
async function touch(type, p) {
  await c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x:p.x,y:p.y,id:1,radiusX:3,radiusY:3,force:1 }] });
}
async function tap(selector, index = 0) {
  const p = await point(selector,index); assert.ok(p.visible, `Unobscured ${selector}`);
  await touch('touchStart',p); await touch('touchEnd',p); await pause();
}
async function layout(count) {
  return c.evaluate(`(()=>{const people=[...document.querySelectorAll('[data-person-id]')],buttons=[...document.querySelectorAll('app-party-weights button')];return {width:innerWidth,height:innerHeight,count:people.length,unique:new Set(people.map(e=>e.dataset.personId)).size,overflow:document.documentElement.scrollWidth>innerWidth,small:buttons.filter(e=>{const r=e.getBoundingClientRect();return r.width<43.9||r.height<43.9}).length,overlap:[...document.querySelectorAll('.weight-row:not(.pair-row),.pair-member')].some(e=>{const p=e.querySelector('.person').getBoundingClientRect(),w=e.querySelector('.weight-controls').getBoundingClientRect();return p.right>w.left+1;})};})()`);
}
try {
  await c.send('Emulation.clearDeviceMetricsOverride');
  await seed(6);
  const native = await layout(6); console.log(JSON.stringify(native));
  check('Native six unique participants, no overflow, 44px controls',native.count===6&&native.unique===6&&!native.overflow&&!native.small&&!native.overlap);
  await tap('[data-action="increase"]');
  check('Touch increase',await c.evaluate(`document.querySelector('[data-weight]').textContent==='2x'`));
  await tap('[data-action="decrease"]');
  check('Touch decrease and minimum',await c.evaluate(`document.querySelector('[data-weight]').textContent==='1x'&&document.querySelector('[data-action="decrease"]').disabled`));
  await tap('[data-action="increase"]');
  await c.evaluate(`document.querySelector('.weight-row').scrollIntoView({block:'start'})`); await pause();
  const drag = await c.evaluate(`(()=>{const a=document.querySelector('.drag-handle').getBoundingClientRect(),b=document.querySelectorAll('.single-drop')[1].getBoundingClientRect();return {a:{x:a.x+a.width/2,y:a.y+a.height/2},b:{x:b.x+b.width/2,y:b.y+35}}})()`);
  await touch('touchStart',drag.a); await pause(250);
  for(let i=1;i<=20;i++){await touch('touchMove',{x:drag.a.x+(drag.b.x-drag.a.x)*i/20,y:drag.a.y+(drag.b.y-drag.a.y)*i/20});await pause(25);}
  await touch('touchEnd',drag.b); await pause(400);
  check('Android touch drag creates shared pair',await c.evaluate(`document.querySelectorAll('[data-pair]').length===1&&document.querySelectorAll('[data-person-id]').length===6`));
  await c.screenshot('specs/002-configurar-pesos-reparto/mobile/native-pair.png');
  await tap('[data-action="separate"]');
  check('Separate restores individual 2x',await c.evaluate(`[...document.querySelectorAll('[data-weight]')].some(e=>e.textContent==='2x')&&document.querySelectorAll('[data-pair]').length===0`));
  await tap('[data-action="join"]');
  await tap('.join-prompt button');
  check('Cancel alternative grouping',await c.evaluate(`!document.querySelector('.join-prompt')`));
  await tap('[data-action="join"]'); await tap('[data-action="choose"]');
  check('Alternative grouping',await c.evaluate(`document.querySelectorAll('[data-pair]').length===1`));
  await tap('[data-action="confirm"]');
  check('Touch confirmation persisted',await c.evaluate(`JSON.parse(localStorage.getItem('panitas.demo.parties.v1'))[0].weights.revision===1`));
  await c.send('Page.reload'); await pause(900);
  check('Reload preserves confirmed pair',await c.evaluate(`document.querySelectorAll('[data-pair]').length===1`));
  for (const width of [320,390]) {
    await c.send('Emulation.setDeviceMetricsOverride',{width,height:740,deviceScaleFactor:2,mobile:true});
    for (const count of [6,50]) {
      await seed(count);
      for (const font of [16,24]) {
        await c.evaluate(`document.documentElement.style.fontSize='${font}px'`); await pause();
        const metrics = await layout(count); console.log(JSON.stringify({width,count,font,...metrics}));
        check(`${width}px ${count} participants text ${font/16*100}%`,metrics.width===width&&metrics.count===count&&metrics.unique===count&&!metrics.overflow&&!metrics.small&&!metrics.overlap);
        const p = await point('[data-action="confirm"]');
        check(`${width}px ${count} text ${font}px final button reachable`,p.visible);
        await c.screenshot(`specs/002-configurar-pesos-reparto/mobile/${width}-${count}-${font}.png`);
      }
    }
  }
} finally {
  await c.send('Emulation.clearDeviceMetricsOverride').catch(()=>{});
  await c.evaluate(`document.documentElement.style.fontSize=''`).catch(()=>{});
  await fs.writeFile('specs/002-configurar-pesos-reparto/mobile/results.json',JSON.stringify({testedAt:new Date().toISOString(),results},null,2));
  c.close();
}
