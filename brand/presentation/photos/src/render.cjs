const { chromium } = require('playwright'); const fs = require('fs');
(async () => { const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1200, height: 1200 } });
  for (const [src, out] of JSON.parse(process.argv[2])) {
    await p.setContent(`<style>html,body{margin:0}svg{display:block;width:1200px;height:1200px}</style>${fs.readFileSync(src, 'utf8')}`);
    await p.screenshot({ path: out });
  } await b.close(); })();
