// Shared helpers: serves the app, plays known sounds into a fake microphone, and exposes the app's internals to the test page only.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const INDEX = process.env.INDEX || path.join(ROOT, 'index.html');   // INDEX=old.html runs the same tests on another version
const SIZES = { phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, desktop: { viewport: { width: 1280, height: 800 } } };
const HOOK = `
;window.T = { S, RT, store, keySpell, midiName, pcName, plainName, computeStreak, readHistory, detectPitch, suggestVoices, VOICES, PATTERNS,
  buildRound, renderRound, renderProgress, renderResults, renderStreakBtn, renderIdlePreview, syncControls, startPressed, togglePause, resetExercise, chooseVoice, openRange, finishExercise, applyTheme, keyName, rootOf,
  scoreDone: typeof scoreDone === 'function' ? scoreDone : null, openMicForTest: () => initMic(),
  get plan(){ return PLAN; }, get mic(){ return !!analyser; }, get pianoReady(){ return pianoReady; } };
`;
function wav(sec){                                    // stands in for the online piano samples
  const sr = 22050, n = sr * sec, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(9000 * Math.sin(2 * Math.PI * 220 * i / sr)), 44 + i * 2);
  return b;
}
const SAMPLE = wav(8);
function serve(){
  const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
  const srv = http.createServer((q, r) => {
    let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
    try {
      let body = fs.readFileSync(p === '/index.html' ? INDEX : path.join(ROOT, p));
      if (p === '/index.html'){ const s = body.toString(), i = s.lastIndexOf('</script>'); body = s.slice(0, i) + HOOK + s.slice(i); }
      r.writeHead(200, { 'content-type': types[path.extname(p)] || 'text/plain' }); r.end(body);
    } catch (e){ r.writeHead(404); r.end(); }
  });
  return new Promise(res => srv.listen(0, '127.0.0.1', () => res(srv)));
}
function pageSetup(opt){
  if (!sessionStorage.getItem('t-init')){ sessionStorage.setItem('t-init', '1'); for (const k in opt.ls) localStorage.setItem(k, opt.ls[k]); }
  window.dayShift = 0; const realNow = Date.now.bind(Date); Date.now = () => realNow() + window.dayShift;
  let hid = false;
  Object.defineProperty(document, 'hidden', { get: () => hid }); Object.defineProperty(document, 'visibilityState', { get: () => hid ? 'hidden' : 'visible' });
  window.leave = () => { hid = true; document.dispatchEvent(new Event('visibilitychange')); };
  window.comeBack = () => { hid = false; document.dispatchEvent(new Event('visibilitychange')); };
  const V = window.voice = { mode: opt.mic || 'ok', delay: opt.micDelay || 0, opened: 0, live: 0, stream: null };
  let ctx, osc, gain, noise, nGain;
  const wave = c => { const n = 12, re = new Float32Array(n), im = new Float32Array(n); for (let h = 1; h < n; h++) im[h] = 1 / h; return c.createPeriodicWave(re, im); };
  V.sing = (midi, amp = 0.2) => { osc.frequency.value = 440 * Math.pow(2, (midi - 69) / 12); gain.gain.value = amp; };
  V.hush = () => { if (gain) gain.gain.value = 0; };
  V.noise = a => { nGain.gain.value = a; };
  // sings the target notes: cents = how far off (number or function, null = silent), late = reaction time in ms
  V.follow = (cents = 0, late = 0) => { const q = []; const f = () => { V.raf = requestAnimationFrame(f); const t = performance.now(), n = T.S.phase === 'sing' && !T.S.paused ? T.S.notes[T.S.current] : null;
    q.push([t, n]); while (q.length > 1 && q[1][0] <= t - late) q.shift(); const m = late ? q[0][1] : n, c = m ? (typeof cents === 'function' ? cents(m) : cents) : null; if (gain){ if (c != null) V.sing(m.midi + c / 100); else V.hush(); } }; f(); };
  const gum = async () => {
    V.opened++;
    if (V.delay) await new Promise(r => setTimeout(r, V.delay));
    if (V.mode === 'deny') throw new DOMException('Permission denied', 'NotAllowedError');
    ctx = new AudioContext(); await ctx.resume(); const dest = ctx.createMediaStreamDestination();
    osc = ctx.createOscillator(); osc.setPeriodicWave(wave(ctx)); gain = ctx.createGain(); gain.gain.value = 0; osc.connect(gain); gain.connect(dest); osc.start();
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noise = ctx.createBufferSource(); noise.buffer = nb; noise.loop = true; nGain = ctx.createGain(); nGain.gain.value = 0; noise.connect(nGain); nGain.connect(dest); noise.start();
    V.stream = dest.stream; const tr = dest.stream.getAudioTracks()[0]; V.track = tr; V.live++; const st = tr.stop.bind(tr); tr.stop = () => { V.live--; st(); };
    return dest.stream;
  };
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: gum }, configurable: true });
}
let browser, srv, starting, launching;   // shared, also when several tests open at the same moment
async function open(opt = {}){
  srv = await (starting ||= serve());
  browser = await (launching ||= chromium.launch({ args: ['--autoplay-policy=' + 'user-gesture-required'] }));
  const ctx = await browser.newContext({ ...SIZES[opt.size || process.env.SIZE || 'phone'], serviceWorkers: 'block', ...(opt.ua ? { userAgent: opt.ua } : {}), timezoneId: opt.tz || 'Asia/Jerusalem' });
  const page = await ctx.newPage(); page.errors = [];
  page.on('pageerror', e => page.errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|Failed to load resource/.test(m.text())) page.errors.push(m.text()); });
  await ctx.route(/^https:\/\//, r => /salamander/.test(r.request().url()) && !opt.noPiano ? r.fulfill({ body: SAMPLE, contentType: 'audio/wav', headers: { 'access-control-allow-origin': '*' } }) : r.abort());
  await page.addInitScript(pageSetup, { mic: opt.mic, micDelay: opt.micDelay, ls: { 'wu-a2hs-hide': '1', 'wu-voice': 'tenor', ...(opt.ls || {}) } });
  await page.goto(`http://127.0.0.1:${srv.address().port}/` + (opt.hash || '')); await page.waitForFunction(() => window.T);
  if (!opt.noPiano) await page.waitForFunction(() => T.pianoReady);
  page.done = () => ctx.close();
  return page;
}
async function close(){ if (browser) await browser.close(); if (srv) srv.close(); }
const wait = ms => new Promise(r => setTimeout(r, ms));
// loudness of what the app is playing right now (RMS over the last ~40 ms)
const meter = p => p.evaluate(() => { const c = Tone.getContext().rawContext; if (!window._an){ window._an = c.createAnalyser(); window._an.fftSize = 2048; Tone.connect(Tone.getDestination(), window._an); } });
const loud = p => p.evaluate(() => { const b = new Float32Array(2048); window._an.getFloatTimeDomainData(b); return Math.sqrt(b.reduce((a, x) => a + x * x, 0) / 2048); });
module.exports = { open, close, wait, meter, loud, SIZES };
