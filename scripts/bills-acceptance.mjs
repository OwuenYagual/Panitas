import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { connectTarget } from './mobile-cdp.mjs';
import { fixture } from './mobile-fixtures.mjs';

const dir = await mkdtemp(join(tmpdir(), 'panitas-bills-'));
const origin = 'http://localhost:4201';
const preview = spawn(process.execPath, ['scripts/mobile-preview.mjs'], {
  stdio: ['ignore', 'pipe', 'inherit'],
});
await new Promise((resolve, reject) => {
  preview.stdout.once('data', resolve);
  preview.once('exit', () => reject(Error('Preview failed')));
});
const browser = spawn(
  process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  [
    '--headless=new',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost',
    '--disable-background-networking',
    '--in-process-gpu',
    '--disable-gpu',
    '--disable-crash-reporter',
    '--disable-breakpad',
    '--no-first-run',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--remote-debugging-port=0',
    '--user-data-dir=' + dir,
    'about:blank',
  ],
  { stdio: 'ignore' },
);
const tabs = [];
let launchError;
browser.on('error', (error) => {
  launchError = error;
});
async function until(fn, ms = 20000) {
  const end = Date.now() + ms;
  do {
    if (await fn()) return;
    await pause(50);
  } while (Date.now() < end);
  throw Error('Timeout ' + fn);
}
async function wait(c, expr, ms) {
  try {
    await until(() => c.evaluate(expr).catch(() => false), ms);
  } catch {
    throw Error(expr + ' ' + (await c.evaluate('document.body.innerText')));
  }
}
const has = (s) => '!!document.querySelector(' + JSON.stringify(s) + ')';
async function click(c, s) {
  await wait(c, has(s));
  await c.evaluate('document.querySelector(' + JSON.stringify(s) + ').click()');
  await pause(120);
}
async function fill(c, name, v) {
  const sel = '[name=' + name + ']';
  await wait(c, has(sel));
  await c.evaluate(
    '(()=>{const e=document.querySelector("' +
      sel +
      '");e.value=' +
      JSON.stringify(v) +
      ';e.dispatchEvent(new Event(e.tagName==="SELECT"?"change":"input",{bubbles:true}))})()',
  );
}
try {
  let port;
  await until(async () => {
    if (launchError) throw launchError;
    return (port = (await readFile(join(dir, 'DevToolsActivePort'), 'utf8').catch(() => '')).split(
      '\n',
    )[0]);
  });
  const tab = async () => {
    const c = await connectTarget(
      await (
        await fetch('http://127.0.0.1:' + port + '/json/new?about:blank', { method: 'PUT' })
      ).json(),
    );
    tabs.push(c);
    await c.send('Page.enable');
    await c.send('Page.addScriptToEvaluateOnNewDocument', {
      source:
        'document.addEventListener("DOMContentLoaded",()=>document.documentElement.style.fontSize="120%");window.confirm=()=>true;',
    });
    return c;
  };
  const host = await tab(),
    guest = await tab();
  await host.send('Page.navigate', { url: origin });
  await wait(host, 'location.origin==="' + origin + '" && document.readyState==="complete"');
  // Demo shares localStorage. Override just the guest session key in the second tab.
  await guest.send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      'const get=Storage.prototype.getItem; Storage.prototype.getItem=function(k){return k==="panitas.demo.session.v1"?JSON.parse(get.call(this,"panitas.demo.users.v1"))[1].id:get.call(this,k)}',
  });
  for (const width of [320, 390]) {
    for (const c of tabs)
      await c.send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 820,
        mobile: true,
        deviceScaleFactor: 1,
      });
    const url = origin + (await host.evaluate('(' + fixture.toString() + ')(3)'));
    await host.send('Page.navigate', { url });
    await click(host, '[data-action=confirm]');
    await wait(host, has('.bill-area'));
    await guest.send('Page.navigate', { url });
    await wait(guest, 'document.querySelector(".badge")?.innerText==="0"');
    assert.equal(
      await guest.evaluate(has('.bill-area > button')),
      false,
      await guest.evaluate('document.body.innerText'),
    );
    const capture = async (c, name, sel) => {
      await c.evaluate('document.querySelector("' + sel + '").scrollIntoView({block:"center"})');
      await pause(300);
      const layout = await c.evaluate(
        '(()=>{const e=document.querySelector("' +
          sel +
          '"),r=e.getBoundingClientRect();return [innerWidth,document.documentElement.scrollWidth,e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))]})()',
      );
      assert.deepEqual(layout, [width, width, true], name + JSON.stringify(layout));
      await c.screenshot(
        'specs/003-gestionar-cuentas-salida/mobile/' + width + '-' + name + '.png',
      );
    };
    await click(host, '.bill-area > button');
    await fill(host, 'title', 'Restaurante');
    await fill(host, 'amount', '10,00');
    await fill(host, 'chargeKind', 'tip');
    await fill(host, 'chargeValue', '10');
    await wait(host, 'document.querySelector("form p")?.innerText.includes("11.00")');
    await capture(host, 'form', 'form button');
    const change = async (sel, n, total, toast) => {
      const start = Date.now();
      await click(host, sel);
      await wait(
        guest,
        'document.querySelector(".badge")?.innerText==="' +
          n +
          '" && document.querySelector(".bill-head")?.innerText.includes("' +
          total +
          '") && document.querySelector(".bill-area aside")?.innerText.includes("' +
          toast +
          '")',
        3000,
      );
      const elapsed = Date.now() - start;
      console.log(width, n, total, elapsed);
      assert.ok(elapsed <= 3000);
      await click(guest, '.bill-area aside button');
    };
    await change('form button', 1, '11.00', '3.67');
    await click(host, 'summary');
    assert.deepEqual(
      await host.evaluate(
        '[...document.querySelectorAll(".ticket-shares .money")].map(e=>e.innerText.trim())',
      ),
      ['3.67', '3.67', '3.66'],
    );
    await capture(host, 'ticket', '.ticket button:last-child');
    await click(host, '.ticket button');
    await fill(host, 'amount', '12');
    await fill(host, 'chargeKind', 'none');
    await change('form button', 2, '12.00', '4.00');
    await change('.ticket button:last-child', 3, '0.00', 'eliminada');
    assert.equal(await guest.evaluate(has('.ticket')), false);
    await guest.send('Page.reload');
    await pause(500);
    await wait(guest, 'document.querySelector(".badge")?.innerText==="3"');
    assert.equal(await guest.evaluate(has('.bill-area aside')), false);
    await click(guest, '.bill-head button');
    await wait(guest, 'document.querySelector(".badge")?.innerText==="0"');
    assert.equal(await guest.evaluate('document.querySelectorAll(".notice-list p").length'), 3);
    await capture(guest, 'notices', '.notice-list');
    await guest.send('Page.navigate', { url: 'about:blank' });
  }
} finally {
  await tabs[0]?.send('Browser.close').catch(() => {});
  for (const c of tabs) c.close();
  preview.kill();
  await pause(500);
  browser.kill();
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
}
