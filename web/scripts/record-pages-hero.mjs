// README hero GIF recorded from the public GitHub Pages site, unmodified.
// The page runs inside an iframe under a drawn browser bar that shows the URL;
// only the bar and the pointer marker are added. Every click is a real click
// on the live page, and all results come from the deployed WASM.
import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const MEDIA = join(ROOT, 'docs/media');
const SITE = process.argv[2] || 'https://rsasaki0109.github.io/BlockSim/';
const SHOWN = SITE.replace(/^https?:\/\//, '');
const WIDTH = 1280, HEIGHT = 800, BAR = 52, OUT_WIDTH = 960, FPS = 10;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const escape = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const wrapper = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;background:#0b111b;overflow:hidden}
.bar{height:${BAR}px;box-sizing:border-box;display:flex;align-items:center;gap:18px;padding:0 18px;background:#1a2230;border-bottom:1px solid #2a3647;font:14px system-ui,sans-serif}
.dots{display:flex;gap:8px}.dots i{width:12px;height:12px;border-radius:50%;display:block}
.url{flex:1;max-width:720px;height:32px;border-radius:16px;background:#0e1520;color:#d8e4f0;display:flex;align-items:center;gap:8px;padding:0 16px}
.url b{color:#63e3bc;font-weight:600}.url span{color:#7f93a8}
iframe{display:block;border:0;width:${WIDTH}px;height:${HEIGHT - BAR}px}
.pointer{position:fixed;z-index:10;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;background:#63e3bc;box-shadow:0 0 0 6px #63e3bc44;pointer-events:none;left:-50px;top:-50px;transition:left .45s ease,top .45s ease,box-shadow .15s,opacity .2s}
</style></head><body>
<div class="bar"><div class="dots"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i></div>
<div class="url">🔒 <b>${escape(SHOWN.split('/')[0])}</b><span>/${escape(SHOWN.split('/').slice(1).join('/'))}</span></div></div>
<iframe src="${escape(SITE)}"></iframe><div class="pointer"></div></body></html>`;

const TMP = await mkdtemp(join(tmpdir(), 'blocksim-pages-hero-'));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  args: ['--no-sandbox'],
});
try {
  const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('dialog', d => d.accept());
  // Serve the wrapper locally at the site's own origin so the iframe is
  // first-party (localStorage works); nothing is sent to the site for it.
  const wrapperUrl = new URL('/__blocksim-capture__.html', SITE).href;
  await page.route(wrapperUrl, route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: wrapper }));
  await page.goto(wrapperUrl);
  const app = page.frameLocator('iframe');
  await expect(app.locator('#status')).toContainText('完了', { timeout: 30000 });
  const frame = page.frames().find(f => f.url().startsWith(SITE));
  assert.ok(frame, 'site frame not found');
  frame.on('pageerror', e => errors.push(String(e)));
  await frame.evaluate(() => { document.documentElement.style.scrollBehavior = 'smooth'; });

  const point = async locator => {
    const box = await locator.boundingBox();
    assert.ok(box, 'target not visible');
    await page.evaluate(({ x, y }) => { const p = document.querySelector('.pointer'); p.style.left = x + 'px'; p.style.top = y + 'px'; p.style.opacity = '1'; }, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    await sleep(550);
  };
  const click = async locator => {
    await point(locator);
    await page.evaluate(() => { document.querySelector('.pointer').style.boxShadow = '0 0 0 14px #63e3bc33'; });
    await locator.click();
    await sleep(160);
    await page.evaluate(() => { document.querySelector('.pointer').style.boxShadow = '0 0 0 6px #63e3bc44'; });
    await sleep(350);
  };
  const scrollTo = async (selector, offset = 0) => {
    await page.evaluate(() => { document.querySelector('.pointer').style.opacity = '0'; });
    await frame.evaluate(({ selector, offset }) => {
      const el = document.querySelector(selector);
      window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - offset, behavior: 'smooth' });
    }, { selector, offset });
    await sleep(1200);
  };
  const graphDone = () => expect(app.locator('#graph-status')).toContainText('完了', { timeout: 30000 });

  const frames = join(TMP, 'frames');
  await mkdir(frames);
  let active = true, count = 0;
  const capturing = (async () => {
    while (active) {
      const start = Date.now();
      await page.screenshot({ path: join(frames, `frame-${String(count++).padStart(4, '0')}.png`) });
      await sleep(Math.max(0, 1000 / FPS - (Date.now() - start)));
    }
  })();
  let failure;
  try {
    // PID Lab: the page as it opens, then the anti-windup comparison.
    await sleep(1800);
    await scrollTo('#output-chart', 330);
    await sleep(2600);

    // Block diagram editor: run the default model and look at the Scope.
    await scrollTo('body');
    await click(app.getByRole('tab', { name: 'ブロック図エディタ' }));
    await graphDone();
    await sleep(600);
    await scrollTo('#graph-run', 30);
    await click(app.locator('#graph-run'));
    await graphDone();
    await sleep(1400);
    await scrollTo('#graph-plot', 90);
    await sleep(2000);

    // Load the vector sample (runs on load) and show its four traces.
    await scrollTo('#graph-sample', 300);
    const select = app.locator('#graph-sample');
    await point(select);
    await select.selectOption('vector');
    await sleep(500);
    await click(app.locator('#graph-load-sample'));
    await graphDone();
    await scrollTo('.graph-viewport', 40);
    await sleep(1800);
    await scrollTo('#graph-plot', 90);
    await sleep(2400);
  } catch (error) { failure = error; } finally { active = false; await capturing; }
  if (failure) throw failure;
  assert.deepEqual(errors, []);
  await page.screenshot({ path: join(TMP, 'hero-poster.png') });
  await context.close();

  const output = join(MEDIA, 'hero.gif');
  const height = Math.round(HEIGHT * OUT_WIDTH / WIDTH);
  const args = ['-hide_banner', '-loglevel', 'error', '-y', '-threads', '2', '-framerate', String(FPS), '-i', join(frames, 'frame-%04d.png'),
    '-filter_complex', `[0:v]scale=${OUT_WIDTH}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`, '-loop', '0', output];
  await new Promise((ok, fail) => {
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = ''; child.stderr.on('data', b => stderr += b);
    child.on('error', fail); child.on('exit', code => code === 0 ? ok() : fail(new Error(stderr)));
  });
  const bytes = (await stat(output)).size;
  assert.ok(bytes < 4_000_000, `hero GIF too large: ${bytes}`);
  const manifestPath = join(MEDIA, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const entry = { file: 'hero.gif', frames: count, duration_seconds: count / FPS, bytes, width: OUT_WIDTH, height, source: SITE };
  const index = manifest.clips.findIndex(c => c.file === 'hero.gif');
  if (index < 0) manifest.clips.unshift(entry); else manifest.clips[index] = entry;
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`hero: ${count} frames, ${(bytes / 1024).toFixed(0)} KiB, poster ${join(TMP, 'hero-poster.png')}`);
  await rm(frames, { recursive: true });
} finally {
  await browser.close();
}
