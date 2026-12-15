const { chromium } = require('playwright');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const exp = Math.floor(Date.now()/1000) + 86400*30;
const uid = '00000000-0000-4000-8000-000000000001';
const jwt = b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:uid,exp,role:'authenticated',aud:'authenticated'})+'.sig';
const user = { id: uid, aud:'authenticated', role:'authenticated', email:'demo@example.com', app_metadata:{}, user_metadata:{}, created_at:'2026-01-01T00:00:00Z' };
const session = { access_token: jwt, refresh_token:'demo', expires_at: exp, expires_in: 86400*30, token_type:'bearer', user };
const mock = require('./mock.js');
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport:{width: +process.argv[3]||390, height: +process.argv[4]||844}, serviceWorkers:'block', deviceScaleFactor: +process.argv[5]||1 });
  await ctx.addInitScript(([s]) => localStorage.setItem('tiflis-v2-auth', s), [JSON.stringify(session)]);
  await ctx.route(/supabase\.co/, async (route) => {
    const req = route.request(); const url = new URL(req.url());
    let body = null; try { body = req.postDataJSON(); } catch {}
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: {'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'} });
    const res = mock(url, body, user);
    console.log('REQ', req.method(), url.pathname + url.search.slice(0,80), body ? JSON.stringify(body).slice(0,120) : '', res === undefined ? '-> UNMOCKED' : '');
    await route.fulfill({ status: res?.status || 200, contentType:'application/json', headers:{'access-control-allow-origin':'*'}, body: JSON.stringify(res?.json ?? res ?? {}) });
  });
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type()==='error') console.log('CONSOLE', m.text().slice(0,200)); });
  await page.goto('http://localhost:5173/' + (process.argv[2]||''));
  await page.waitForTimeout(4000);
  await page.screenshot({ path: process.argv[6] || 'probe.png' });
  await browser.close();
})();
