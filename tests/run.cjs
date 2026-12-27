// node tests/run.cjs [filter]      INDEX=/path/old.html node tests/run.cjs   → same tests on another version
const assert = require('assert'), { open, close, wait, meter, loud, SIZES } = require('./harness.cjs');
const tests = [], test = (name, fn) => tests.push([name, fn]);
const FAST = p => p.evaluate(() => { T.S.bpm = 240; });
const phase = (p, ph) => p.waitForFunction(x => T.S.phase === x && !T.S.counting, ph, { timeout: 25000 });
const setup = (p, o) => p.evaluate(o => { Object.assign(T.S, o); T.syncControls(); T.renderIdlePreview(); }, o);
const near = (a, b, d, m) => assert(Math.abs(a - b) <= d, `${m}: ${a} (expected ${b}±${d})`);

/* ---------- pitch detection ---------- */
test('pitch: known tones E2–C6 within 5 cents, 44.1/48/96 kHz', async () => {
  const p = await open(); const bad = await p.evaluate(() => { const out = [];
    for (const sr of [44100, 48000, 96000]) for (let m = 40; m <= 84; m += 2) for (const tilt of [0, 1, 2]){
      const f = 440 * 2 ** ((m - 69) / 12), b = new Float32Array(2048);
      for (let i = 0; i < 2048; i++) for (let h = 1; h <= (tilt ? 10 : 1); h++) b[i] += .1 * Math.sin(2 * Math.PI * f * h * i / sr + h) / h ** tilt;
      const c = 1200 * Math.log2(T.detectPitch(b, sr) / f); if (!(Math.abs(c) < 5)) out.push([sr, m, tilt, Math.round(c)].join('/')); }
    return out; }); assert.deepStrictEqual(bad, []); await p.done(); });
test('pitch: no octave jump when an overtone is 12 dB louder than the note', async () => {
  const p = await open(); const bad = await p.evaluate(() => { const out = [];
    for (const H of [2, 3]) for (let m = 40; m <= 72; m += 2){ const f = 440 * 2 ** ((m - 69) / 12), b = new Float32Array(2048);
      for (let i = 0; i < 2048; i++) for (let h = 1; h < 8; h++) b[i] += .02 * (h === H ? 4 : 1 / Math.sqrt(h)) * Math.sin(2 * Math.PI * f * h * i / 48000 + h * h);
      const c = 1200 * Math.log2(T.detectPitch(b, 48000) / f); if (!(Math.abs(c) < 20)) out.push(`x${H} midi${m} ${Math.round(c)}c`); }
    return out; }); assert.deepStrictEqual(bad, []); await p.done(); });
test('pitch: a hum in a noisy room, under 1.5% wrong frames', async () => {
  const p = await open(); const r = await p.evaluate(() => { let seed = 7, bad = 0, n = 0; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, g = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(6.2832 * rnd());
    for (let m = 40; m <= 64; m += 2) for (let k = 0; k < 25; k++){ const f = 440 * 2 ** ((m - 69) / 12), b = new Float32Array(2048), ph = rnd() * 6;
      for (let i = 0; i < 2048; i++) b[i] = .14 * Math.sin(2 * Math.PI * f * i / 48000 + ph) + .03 * g();
      const c = 1200 * Math.log2(T.detectPitch(b, 48000) / f); n++; if (!(Math.abs(c) < 50)) bad++; }
    return bad / n * 100; }); assert(r < 1.5, r.toFixed(1) + '% wrong'); await p.done(); });
test('pitch: noise and silence are not notes', async () => {
  const p = await open(); const r = await p.evaluate(() => { let hits = 0; for (let k = 0; k < 40; k++){ const b = new Float32Array(2048).map(() => (Math.random() - .5) * .2), f = T.detectPitch(b, 48000); if (f > 65 && f < 1400) hits++; } return [hits, T.detectPitch(new Float32Array(2048), 48000)]; });
  assert(r[0] <= 1, r[0] + '/40 noise hits'); assert(!(r[1] > 65), 'silence ' + r[1]); await p.done(); });
test('pitch: live microphone — low, high, off-key, noisy, quiet', async () => {
  const p = await open(); await setup(p, { showNotes: true }); await p.click('#settingsBtn'); await p.click('#settingsModal .range-open'); await p.click('#rtGo'); await p.waitForFunction(() => T.mic);
  const read = async () => { await wait(450); return p.evaluate(() => T.S.liveMidi); };
  for (const [m, amp] of [[40, .2], [84, .2], [57.4, .2], [62.6, .2], [55, .02]]){ await p.evaluate(([m, a]) => voice.sing(m, a), [m, amp]); near(await read(), m, .06, 'midi ' + m); }
  await p.evaluate(() => { voice.sing(48, .2); voice.noise(.05); }); near(await read(), 48, .15, 'noisy C3');
  await p.evaluate(() => { voice.hush(); }); assert.strictEqual(await read(), null, 'noise only');
  await p.evaluate(() => { voice.noise(0); voice.sing(60, .002); }); assert.strictEqual(await read(), null, 'too quiet'); await p.done(); });

/* ---------- note names ---------- */
const KEYS = { major: 'C D E F G A B|Db Eb F Gb Ab Bb C|D E F# G A B C#|Eb F G Ab Bb C D|E F# G# A B C# D#|F G A Bb C D E|F# G# A# B C# D# E#|G A B C D E F#|Ab Bb C Db Eb F G|A B C# D E F# G#|Bb C D Eb F G A|B C# D# E F# G# A#',
  minor: 'C D Eb F G Ab Bb|C# D# E F# G# A B|D E F G A Bb C|Eb F Gb Ab Bb Cb Db|E F# G A B C D|F G Ab Bb C Db Eb|F# G# A B C# D E|G A Bb C D Eb F|G# A# B C# D# E F#|A B C D E F G|Bb C Db Eb F Gb Ab|B C# D E F# G A' };
test('names: all 24 scales follow the circle of fifths', async () => {
  const p = await open(); for (const mode of ['major', 'minor']) for (const [i, row] of KEYS[mode].split('|').entries()){
    const got = await p.evaluate(([i, mode]) => { Object.assign(T.S, { mode, pattern: 'five', root: 48 + i }); T.buildRound(48 + i); const up = [1, 2, 3, 4, 5, 6, 7].map(d => T.pcName(48 + i + (mode === 'major' ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10])[d - 1])); return [up.join(' '), T.keyName(48 + i)]; }, [i, mode]);
    assert.strictEqual(got[0], row); assert.strictEqual(got[1], `${row.split(' ')[0]} ${mode === 'major' ? 'Major' : 'Minor'}`); }
  await p.done(); });
test('names: octave numbers at the B/C border (Cb, E#)', async () => {
  const p = await open(); const r = await p.evaluate(() => { const n = (root, mode, m) => { Object.assign(T.S, { root, mode }); return T.midiName(m); }; return [n(51, 'minor', 54), n(51, 'minor', 59), n(54, 'major', 65), n(48, 'major', 60)]; });
  assert.deepStrictEqual(r, ['Gb3', 'Cb4', 'E#4', 'C4']); await p.done(); });
test('names: first/last root and voice range keep their own names, whatever the current key', async () => {
  const p = await open({ ls: { 'wu-voice': 'alto' } }); const r = await p.evaluate(() => { const S = T.S, t = id => document.getElementById(id).textContent; S.showNotes = true; S.pattern = 'five';
    S.mode = 'major'; S.root = 54; S.roundsWanted = null; T.renderProgress(); const a = [t('rangeLow'), t('rangeHigh')];
    S.mode = 'major'; S.root = 53; S.roundsWanted = 14; T.renderProgress(); const b = t('progText');
    S.mode = 'minor'; S.root = 63; S.roundsWanted = 11; S.results = Array.from({ length: 11 }, () => ({ key: '', hits: 1, total: 1, pct: 100, misses: [] })); T.finishExercise(); return [a, b, t('finalText')]; });
  assert.deepStrictEqual(r[0], ['F3', 'F5']); assert(/עד שורש F#4/.test(r[1]), r[1]); assert(/F3 → Eb4/.test(r[2]), r[2]);
  const q = await p.evaluate(() => { const S = T.S; document.getElementById('finalModal').classList.remove('open'); S.mode = 'minor'; S.voice = T.VOICES.find(v => v.id === 'bass'); S.midStart = true; S.roundsWanted = 10; S.pattern = 'five'; S.root = T.rootOf(9);
    S.results = Array.from({ length: 10 }, () => ({ key: '', hits: 1, total: 1, pct: 100, misses: [] })); T.finishExercise(); return [T.rootOf(0), T.rootOf(9), document.getElementById('finalText').textContent]; });
  assert.deepStrictEqual(q.slice(0, 2), [44, 53]); assert(/G#2 → F3/.test(q[2]), q[2]); await p.done(); });
test('names: range test uses the usual names (Db Eb F# Ab Bb)', async () => {
  const p = await open(); assert.strictEqual(await p.evaluate(() => [49, 51, 54, 56, 58].map(T.plainName).join(' ')), 'Db3 Eb3 F#3 Ab3 Bb3'); await p.done(); });
test('names: in minor, a note sung right shows the same degree as the target', async () => {
  const p = await open(); await setup(p, { mode: 'minor', pattern: 'five', bpm: 90, roundsWanted: 1 }); await p.evaluate(() => voice.follow(0)); await p.click('#bigStart'); await phase(p, 'sing');
  await p.waitForFunction(() => T.S.current === 2); await wait(450);
  assert.deepStrictEqual(await p.evaluate(() => ['targetNote', 'sungNote'].map(i => document.getElementById(i).textContent)), ['3', '3']); await p.done(); });

/* ---------- exercise ---------- */
test('exercise: in tune = hits, 80 cents off = misses with the right distance, octave up = miss unless allowed', async () => {
  for (const [cents, oct, tol, want, dev] of [[0, false, 30, 7, null], [80, false, 70, 0, '80¢ גבוה'], [1200, false, 70, 0, '12.0 חצאי טון גבוה'], [1200, true, 30, 5, null], [-40, false, 50, 7, null], [-40, false, 30, 0, '40¢ נמוך']]){
    const p = await open(); await setup(p, { pattern: cents === 1200 ? 'down5' : 'leaps', bpm: 120, roundsWanted: 1, tol, octaveFree: oct }); await p.evaluate(c => voice.follow(c), cents); await p.click('#bigStart');
    await p.waitForSelector('#finalModal.open', { timeout: 30000 }); const r = await p.evaluate(() => [T.S.results[0].hits, document.getElementById('missWrap').textContent, T.readHistory().length]);
    assert.strictEqual(r[0], want, `${cents}c tol ${tol}: ${r[0]} hits`); assert.strictEqual(r[2], 1);
    if (dev){ const d = +/([\d.]+)(¢| חצאי)/.exec(r[1])[1]; near(d, parseFloat(dev), dev.includes('¢') ? 25 : .6, 'distance'); assert(r[1].includes(dev.split(' ').pop()), r[1]); }
    await p.done(); } });
test('exercise: 80 cents off is a miss also next to a semitone, a late singer in tune is not', async () => {
  for (const [cents, late, pattern, mode, min, max] of [[80, 0, 'five', 'major', 0, 0], [80, 0, 'down5', 'major', 0, 0], [80, 150, 'five', 'major', 0, 0], [-80, 0, 'five', 'minor', 0, 0], [0, 180, 'five', 'major', 9, 9], [0, 180, 'down5', 'major', 5, 5]]){
    const p = await open(); await setup(p, { pattern, mode, bpm: 120, roundsWanted: 1, tol: 50 }); await p.evaluate(([c, l]) => voice.follow(c, l), [cents, late]); await p.click('#bigStart'); await p.waitForSelector('#finalModal.open', { timeout: 30000 });
    const h = await p.evaluate(() => T.S.results[0].hits); assert(h >= min && h <= max, `${cents}c, ${late} ms late, ${pattern} ${mode}: ${h} hits`); await p.done(); } });
for (const [cents, late, pattern, bpm, min, max] of [[0, 250, 'arp2', 140, 12, 13], [0, 0, 'arp2', 140, 12, 13], [20, 120, 'melody', 140, 18, 20], [80, 250, 'five', 140, 0, 0], [80, 120, 'melody', 140, 0, 1], [-85, 250, 'five', 120, 0, 0]])
  test(`timing: ${cents} cents off, ${late} ms late, ${pattern} at ${bpm} → ${min}–${max} hits`, async () => {
    const p = await open(); await setup(p, { pattern, bpm, roundsWanted: 1, tol: 50 }); await p.evaluate(([c, l]) => voice.follow(c, l), [cents, late]); await p.click('#bigStart'); await p.waitForSelector('#finalModal.open', { timeout: 40000 });
    const r = await p.evaluate(() => [T.S.results[0].hits, T.S.delay, T.S.results[0].misses.map(m => Math.round(m.dev))]); assert(r[0] >= min && r[0] <= max, JSON.stringify(r)); await p.done(); });
test('timing: 1,000+ simulated singers — uneven timing, unsteady pitch, any delay, every pattern and tempo', async () => {
  const p = await open(); const r = await p.evaluate(async () => {
    await T.openMicForTest(); const S = T.S; let seed = 5; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, sum = {}; S.tol = 50; let slow = 0, runs = 0; const low = [];
    for (const pat of T.PATTERNS) for (const bpm of [90, 120, 140]) for (const mode of ['major', 'minor']) for (const cents of [0, 20, 80, -80]) for (const late of [0, 120, 240, 360, 450]){
      Object.assign(S, { pattern: pat.id, mode, bpm, root: 50, delay: 120 }); T.buildRound(50); const bm = 60000 / bpm; let t = 0; S.notes.forEach(n => { n.t0 = t; n.len = n.dur * bm; t += n.len + (n.rest || 0) * bm; n.done = true; });
      const on = S.notes.map(n => n.t0 + late + (rnd() - .5) * 100); S.heard = [];
      for (let x = 0, dt; x < t + 520; x += dt){ dt = 14 + rnd() * 8; let k = -1; while (k + 1 < on.length && x >= on[k + 1]) k++; const n = S.notes[k], quiet = !n || x > on[k] + n.len + 60; S.heard.push({ t: x, dt, m: quiet ? null : n.midi + (cents + (rnd() - .5) * 40) / 100 }); }
      const t1 = performance.now(); T.scoreDone(); slow = Math.max(slow, performance.now() - t1); runs++;
      const hits = S.notes.filter(n => n.st.result === 'hit').length, k = Math.abs(cents) > 50 ? 'off' : 'in', q = sum[k] ||= [0, 0]; q[0] += hits; q[1] += S.notes.length; if (k === 'in' ? hits < S.notes.length * .8 : hits > Math.max(1, S.notes.length * .15)) low.push([pat.id, bpm, mode, cents, late, hits + '/' + S.notes.length, S.delay].join(' ')); }
    return { in: sum.in[0] / sum.in[1], off: sum.off[0] / sum.off[1], slow, runs, low }; });
  console.log('       ', JSON.stringify({ ...r, low: r.low.length }), r.low.slice(0, 12).join(' | ')); assert(r.in > .97 && r.off < .02, 'see the line above'); assert(r.slow < 40, 'scoring took ' + r.slow); await p.done(); });
test('timing: the wrong notes are the ones marked, for a singer who is late', async () => {
  const p = await open(); await setup(p, { pattern: 'arp2', bpm: 140, roundsWanted: 1, tol: 50 }); await p.evaluate(() => voice.follow(n => [3, 8].includes(T.S.notes.indexOf(n)) ? 130 : 0, 200)); await p.click('#bigStart'); await p.waitForSelector('#finalModal.open', { timeout: 40000 });
  assert.deepStrictEqual(await p.evaluate(() => T.S.notes.map((n, i) => n.st.result === 'miss' ? i : -1).filter(i => i >= 0)), [3, 8]); await p.done(); });
test('hold: letting go in the middle is not a hit, a breath is allowed', async () => {
  for (const [share, want] of [[.4, 0], [.85, 1]]){ const p = await open(); await setup(p, { pattern: 'hold', bpm: 140, roundsWanted: 1 }); await p.evaluate(s => voice.follow(n => performance.now() < n.start + s * (n.end - n.start) ? 0 : null), share); await p.click('#bigStart');
    await p.waitForSelector('#finalModal.open', { timeout: 30000 }); assert.strictEqual(await p.evaluate(() => T.S.results[0].hits), want, `held ${share * 100}%`); await p.done(); } });
test('hold: a slow phone (10 frames a second) still gets the hit, and still misses when letting go', async () => {
  for (const [share, want] of [[1, 1], [.4, 0]]){ const p = await open(); await setup(p, { pattern: 'hold', bpm: 140, roundsWanted: 1 }); await p.evaluate(s => { const raf = window.requestAnimationFrame; window.requestAnimationFrame = f => setTimeout(() => raf(f), 85); voice.follow(n => performance.now() < n.start + s * (n.end - n.start) ? 0 : null); }, share);
    await p.click('#bigStart'); await p.waitForSelector('#finalModal.open', { timeout: 30000 }); assert.strictEqual(await p.evaluate(() => T.S.results[0].hits), want, `held ${share * 100}%`); await p.done(); } });
test('closing the app in the middle keeps the finished rounds, and going on updates the same entry', async () => {
  const p = await open(); await setup(p, { pattern: 'down5', bpm: 240, roundsWanted: 3 }); await p.click('#bigStart'); await p.waitForFunction(() => T.S.results.length === 1, null, { timeout: 20000 }); await p.evaluate(() => { leave(); dispatchEvent(new Event('pagehide')); });
  assert.deepStrictEqual(await p.evaluate(() => T.readHistory().map(x => x.rounds + '/' + x.total)), ['1/3']); await p.evaluate(() => comeBack()); await p.click('#pauseBtn'); await p.waitForSelector('#finalModal.open', { timeout: 20000 }); await p.click('#finalClose');
  assert.deepStrictEqual(await p.evaluate(() => T.readHistory().map(x => x.rounds + '/' + x.total)), ['3/3']); await setup(p, { roundsWanted: 1 }); await p.click('#bigStart'); await p.waitForSelector('#finalModal.open', { timeout: 20000 }); assert.strictEqual(await p.evaluate(() => T.readHistory().length), 2);
  await p.click('#finalClose'); await setup(p, { roundsWanted: 3 }); await p.click('#bigStart'); await p.waitForFunction(() => T.S.results.length === 1, null, { timeout: 20000 }); await p.evaluate(() => leave()); await p.reload(); await p.waitForFunction(() => window.T);
  assert.strictEqual(await p.evaluate(() => T.readHistory().length), 3); await p.done(); });
test('hold: a steady long note is a hit and draws a flat line; pausing silences the piano and the score survives', async () => {
  const p = await open(); await meter(p); await setup(p, { pattern: 'hold', bpm: 140, roundsWanted: 1 }); await p.evaluate(() => voice.follow(10)); await p.click('#bigStart'); await phase(p, 'sing'); await wait(700);
  assert(await loud(p) > .01, 'piano audible'); await p.click('#pauseBtn'); await wait(1700); const l = await loud(p); assert(l < .002, 'piano still sounding after pause: ' + l.toFixed(3));
  await p.click('#pauseBtn'); await p.waitForSelector('#finalModal.open', { timeout: 20000 });
  const r = await p.evaluate(() => [T.S.results[0].hits, T.S.results[0].avgCents, T.S.notes[0].st.inMs]); assert.strictEqual(r[0], 1); near(r[1], 10, 4, 'average distance'); near(r[2], 3428, 500, 'time in tune'); await p.done(); });
test('reset: going home silences a long piano note', async () => {
  const p = await open(); await meter(p); await setup(p, { pattern: 'hold', bpm: 90, roundsWanted: 1 }); await p.click('#bigStart'); await phase(p, 'demo'); await p.waitForFunction(() => T.S.current === 0); await wait(400);
  await p.click('#resetBtn'); await wait(1700); const l = await loud(p); assert(l < .002, 'still sounding: ' + l.toFixed(3)); await p.done(); });
test('reset while the piano is loading: the exercise must not start on the home screen', async () => {
  const p = await open({ noPiano: true }); await p.click('#bigStart'); await wait(300); await p.click('#resetBtn'); await wait(3500);
  assert.deepStrictEqual(await p.evaluate(() => [T.S.running, document.body.classList.contains('in-workout')]), [false, false]);
  await p.click('#bigStart'); await phase(p, 'demo'); assert.strictEqual(await p.evaluate(() => T.S.running), true); await p.done(); });
test('theme change during a workout keeps the workout layout', async () => {
  const p = await open(); await p.click('#bigStart'); await phase(p, 'demo'); await p.click('#settingsBtn'); await p.click('.swatch[data-theme=candy]');
  assert.deepStrictEqual(await p.evaluate(() => [document.body.classList.contains('in-workout'), document.body.classList.contains('theme-candy'), getComputedStyle(document.getElementById('sheet')).display]), [true, true, 'none']); await p.done(); });
test('voice change during a workout saves the finished rounds under the voice that sang them', async () => {
  const p = await open(); await setup(p, { pattern: 'down5', bpm: 240, roundsWanted: 3 }); await p.click('#bigStart'); await p.waitForFunction(() => T.S.results.length === 1, null, { timeout: 20000 });
  await p.click('#settingsBtn'); await p.click('#voiceDdBtn'); await p.click('.dd-item[data-id=bass]'); const h = await p.evaluate(() => T.readHistory()); assert.strictEqual(h.length, 1); assert.strictEqual(h[0].voice, 'טנור'); await p.done(); });
test('teacher link opened during a workout saves the finished rounds under the exercise that was sung', async () => {
  const p = await open(); await setup(p, { pattern: 'down5', bpm: 240, roundsWanted: 3 }); await p.click('#bigStart'); await p.waitForFunction(() => T.S.results.length === 1, null, { timeout: 20000 });
  await p.evaluate(() => { location.hash = '#w=' + btoa(JSON.stringify({ p: ['arp'], m: 'minor', b: 120 })); }); await p.waitForFunction(() => T.plan);
  const h = await p.evaluate(() => T.readHistory()); assert.deepStrictEqual(h.map(x => [x.pattern, x.mode]), [['יורד מ-5', 'major']]); await p.done(); });
test('volume buttons play their preview, also after leaving the app and coming back', async () => {
  const p = await open(); await meter(p); await p.evaluate(() => { leave(); comeBack(); }); await p.click('#settingsBtn'); await p.click('#boostSeg button[data-boost="1"]'); await wait(500);
  assert(await loud(p) > .01, 'silent preview, context ' + await p.evaluate(() => Tone.getContext().state)); await p.done(); });

/* ---------- quick 5-minute warm-up ---------- */
test('quick warm-up: five exercises in order, middle of the range, then back to normal', async () => {
  const p = await open(); await p.evaluate(() => voice.follow(0)); await p.click('#quickBtn'); const seen = [];
  for (let i = 0; i < 5; i++){ await phase(p, 'demo'); const s = await p.evaluate(() => { const S = T.S; const o = [S.pattern, S.root, S.notes.length, T.S.totalRounds, document.getElementById('statusPill').textContent]; S.bpm = 600; S.roundIdx = S.totalRounds - 1; return o; }); seen.push(s);
    await p.waitForSelector('#finalModal.open', { timeout: 40000 }); if (i < 4) await p.click('#planNextBtn'); }
  assert.deepStrictEqual(seen.map(x => x[0]), ['hold', 'five', 'down5', 'arp', 'arp2']); assert.deepStrictEqual(seen.map(x => x[3]), [8, 8, 8, 8, 6]); assert(/הממ/.test(seen[0][4]));
  assert.strictEqual(await p.textContent('#finalTitle'), 'החימום המהיר הושלם!'); await p.click('#finalClose');
  assert.deepStrictEqual(await p.evaluate(() => [T.S.roundsWanted, T.S.midStart, T.plan, getComputedStyle(document.getElementById('planBar')).display]), [null, false, null, 'none']); await p.done(); });

/* ---------- range test ---------- */
const hold = async (p, m) => { await p.evaluate(m => voice.sing(m), m); await wait(800); await p.evaluate(() => voice.hush()); await wait(200); };
const openRange = async p => { await p.click('#settingsBtn'); await p.click('#settingsModal .range-open'); await p.click('#rtGo'); };
test('range test: low, high, result — and it works a second time', async () => {
  const p = await open(); for (let k = 0; k < 2; k++){ await openRange(p); await wait(500); assert.strictEqual(await p.locator('#rtLive').count(), 1, `run ${k + 1}: "${await p.textContent('#rangeBody')}"`); await p.waitForFunction(() => T.mic);
    await hold(p, 47); await hold(p, 45); assert.strictEqual(await p.textContent('#rtGot'), 'A2'); await p.click('#rtNext'); await hold(p, 60); await hold(p, 69); assert.strictEqual(await p.textContent('#rtGot'), 'A4'); await p.click('#rtNext');
    assert.strictEqual(await p.getAttribute('.range-pick .best', 'data-v'), 'baritone'); await p.click('#rangeClose'); await p.click('#settingsClose'); assert.strictEqual(await p.evaluate(() => voice.live), 0, 'mic closed'); }
  await p.done(); });
test('range test: each voice type is suggested for its own range', async () => {
  const p = await open(); assert.deepStrictEqual(await p.evaluate(() => T.VOICES.filter(v => T.suggestVoices(v.low, v.high).top !== v).map(v => v.id)), []); await p.done(); });
test('range test: leaving the app and coming back keeps listening and keeps the note', async () => {
  const p = await open(); await openRange(p); await p.waitForFunction(() => T.mic); await hold(p, 45); await p.evaluate(() => leave()); await wait(300); assert.strictEqual(await p.evaluate(() => voice.live), 0); await p.evaluate(() => comeBack()); await wait(600);
  assert.strictEqual(await p.evaluate(() => T.mic), true, 'microphone is not listening'); assert.strictEqual(await p.textContent('#rtGot'), 'A2'); await hold(p, 43); assert.strictEqual(await p.textContent('#rtGot'), 'G2'); await p.done(); });
test('range test: closing while the permission question is open does not leave the microphone on', async () => {
  const p = await open({ micDelay: 900 }); await openRange(p); await wait(200); await p.click('#rangeClose'); await wait(1400); assert.deepStrictEqual(await p.evaluate(() => [voice.live, T.mic]), [0, false]); await p.done(); });

/* ---------- streak ---------- */
const at = (y, mo, d, h, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
test('streak: midnight, gaps, year end and clock change', async () => {
  const p = await open(); const run = (list, now) => p.evaluate(([l, n]) => { const t = a => new Date(a[0], a[1] - 1, a[2], a[3], a[4] || 0).getTime(); return T.computeStreak(l.map(a => ({ t: t(a) })), t(n)); }, [list, now]);
  assert.strictEqual(await run([[2026, 5, 1, 23, 59], [2026, 5, 2, 0, 1]], [2026, 5, 2, 0, 2]), 2); assert.strictEqual(await run([[2026, 5, 1, 0, 5], [2026, 5, 1, 23, 55]], [2026, 5, 2, 23, 59]), 1);
  assert.strictEqual(await run([[2026, 5, 1, 23, 59]], [2026, 5, 3, 0, 0]), 0); assert.strictEqual(await run([[2026, 12, 30, 9], [2026, 12, 31, 9], [2027, 1, 1, 9]], [2027, 1, 1, 10]), 3);
  assert.strictEqual(await run([[2026, 3, 26, 23, 30], [2026, 3, 27, 23, 30], [2026, 3, 28, 0, 30]], [2026, 3, 28, 1]), 3); assert.strictEqual(await run([[2026, 10, 24, 23, 30], [2026, 10, 25, 23, 30], [2026, 10, 26, 0, 10]], [2026, 10, 26, 1]), 3); await p.done(); });
const session = async (p, startAt, endAt) => {       // two rounds, the clock jumps between them
  await setup(p, { pattern: 'down5', bpm: 240, roundsWanted: 2 }); await p.evaluate(t => { dayShift = 0; dayShift = t - Date.now(); }, startAt); await p.evaluate(() => T.startPressed()); await p.waitForFunction(() => T.S.results.length === 1, null, { timeout: 20000 });
  await p.evaluate(t => { dayShift = 0; dayShift = t - Date.now(); }, endAt); await p.waitForSelector('#finalModal.open', { timeout: 20000 }); await p.click('#finalClose'); };
test('streak: a warm-up that crosses midnight does not break the streak', async () => {
  const D = n => { const d = new Date(); d.setDate(d.getDate() + n); return h => new Date(d.getFullYear(), d.getMonth(), d.getDate(), h[0], h[1]).getTime(); };
  const p = await open({ tz: process.env.TZ || 'UTC', ls: { 'wu-history': JSON.stringify([{ t: D(0)([20, 0]), voice: 'טנור', pattern: 'x', mode: 'major', bpm: 90, rounds: 1, total: 1, pct: 90, hits: 1, notes: 1 }]) } });
  await session(p, D(1)([23, 58]), D(2)([0, 2])); assert.strictEqual(await p.evaluate(() => T.computeStreak(T.readHistory())), 3); await session(p, D(3)([20, 0]), D(3)([20, 1])); assert.strictEqual(await p.evaluate(() => T.computeStreak(T.readHistory())), 4);
  assert.strictEqual(await p.evaluate(() => T.readHistory().length), 3); assert((await p.textContent('#historyBtn')).includes('רצף 4')); await p.done(); });
const three = () => JSON.stringify([0, 1, 2].map(k => ({ t: Date.now() - k * 864e5, voice: 'טנור', pattern: 'x', mode: 'major', bpm: 90, rounds: 1, total: 1, pct: 90, hits: 1, notes: 1 })));
test('streak: the home button is refreshed when the app comes back on another day', async () => {
  const p = await open({ ls: { 'wu-history': three() } }); assert((await p.textContent('#historyBtn')).includes('רצף 3')); await p.evaluate(() => { leave(); dayShift = 3 * 864e5; comeBack(); }); assert(!(await p.textContent('#historyBtn')).includes('רצף'), await p.textContent('#historyBtn')); await p.done(); });
test('streak: clearing the history clears the home button', async () => {
  const p = await open({ ls: { 'wu-history': three() } }); await p.click('#historyBtn'); await p.click('#historyClear'); await p.click('#historyClear'); assert.strictEqual(await p.evaluate(() => T.readHistory().length), 0); assert(!(await p.textContent('#historyBtn')).includes('רצף'), await p.textContent('#historyBtn')); await p.done(); });

/* ---------- microphone refused ---------- */
test('mic refused: the exercise plays to the end unscored, range test explains, allowing later works', async () => {
  const p = await open({ mic: 'deny' }); await setup(p, { pattern: 'down5', bpm: 240, roundsWanted: 1 }); await p.click('#bigStart'); await wait(300); assert(/אין גישה/.test(await p.textContent('#micBadge'))); await p.waitForSelector('#finalModal.open', { timeout: 20000 });
  assert.strictEqual(await p.evaluate(() => T.S.results[0].pct), null); assert.strictEqual(await p.evaluate(() => T.readHistory()[0].pct), null); await p.click('#finalClose'); await openRange(p); await wait(300); assert(/אין גישה/.test(await p.textContent('#rangeBody'))); await p.click('#rtOk');
  await p.click('#settingsClose'); await p.evaluate(() => { voice.mode = 'ok'; }); await openRange(p); await wait(500); assert.strictEqual(await p.evaluate(() => T.mic), true); assert.deepStrictEqual(p.errors, []); await p.done(); });
test('mic unplugged in the middle: notes are skipped, not failed, and the next start listens again', async () => {
  const p = await open(); await setup(p, { pattern: 'down5', bpm: 240, roundsWanted: 1 }); await p.click('#bigStart'); await phase(p, 'demo'); await p.evaluate(() => { voice.track.stop(); voice.track.dispatchEvent(new Event('ended')); });
  await p.waitForSelector('#finalModal.open', { timeout: 20000 }); assert.strictEqual(await p.evaluate(() => T.S.results[0].pct), null); await p.click('#againBtn'); await wait(500); assert.strictEqual(await p.evaluate(() => voice.opened), 2); await p.done(); });

/* ---------- leaving the app ---------- */
const away = async (p, ms = 500) => { await p.evaluate(() => leave()); await wait(ms); };
test('background while singing: pauses, mic off, resumes from the same place and scores', async () => {
  const p = await open(); await setup(p, { pattern: 'five', bpm: 140, roundsWanted: 1 }); await p.evaluate(() => voice.follow(0)); await p.click('#bigStart'); await phase(p, 'sing'); await p.waitForFunction(() => T.S.current === 3); await away(p, 1500);
  assert.deepStrictEqual(await p.evaluate(() => [T.S.paused, T.S.current, voice.live]), [true, 3, 0]); await p.evaluate(() => comeBack()); await wait(200); await p.click('#pauseBtn'); await p.waitForSelector('#finalModal.open', { timeout: 20000 }); assert.strictEqual(await p.evaluate(() => T.S.results[0].hits), 9); await p.done(); });
test('background during the count-in after a pause: stays paused', async () => {
  const p = await open(); await setup(p, { pattern: 'five', bpm: 140, roundsWanted: 1 }); await p.click('#bigStart'); await phase(p, 'sing'); await p.waitForFunction(() => T.S.current === 2); await p.click('#pauseBtn'); await p.click('#pauseBtn'); await wait(700); await away(p, 3000);
  assert.deepStrictEqual(await p.evaluate(() => [T.S.paused, T.S.counting, T.S.current]), [true, false, 2]); await p.evaluate(() => comeBack()); assert.strictEqual(await p.textContent('#pauseBtn'), 'המשך'); await p.evaluate(() => voice.follow(0)); await p.click('#pauseBtn'); await p.waitForSelector('#finalModal.open', { timeout: 20000 }); assert(await p.evaluate(() => T.S.results[0].hits) >= 7); await p.done(); });
test('background during the first count-in: the first note still gets its full time after coming back', async () => {
  const p = await open(); await setup(p, { pattern: 'five', bpm: 140, roundsWanted: 1 }); await p.evaluate(() => voice.follow(0)); await p.click('#bigStart'); await p.waitForFunction(() => T.S.counting, null, { timeout: 20000 }); await away(p, 4000); await p.evaluate(() => comeBack()); await wait(200); await p.click('#pauseBtn');
  await p.waitForFunction(() => !T.S.paused && T.S.running, null, { timeout: 10000 }); near(await p.evaluate(() => T.S.notes[0].start - performance.now()), 0, 80, 'first note starts (ms from now)'); await p.waitForSelector('#finalModal.open', { timeout: 20000 }); assert.strictEqual(await p.evaluate(() => T.S.results[0].hits), 9); await p.done(); });
test('background while the piano is loading: nothing starts behind the back', async () => {
  const p = await open({ noPiano: true }); await p.click('#bigStart'); await wait(400); await away(p, 3500); assert.strictEqual(await p.evaluate(() => T.S.running), false); await p.evaluate(() => comeBack()); await p.click('#startBtn'); await wait(500); assert.deepStrictEqual(await p.evaluate(() => [T.S.running, T.mic]), [true, true]); await p.done(); });

/* ---------- screens ---------- */
test('screens: the workout card is not cut at heights 540–900', async () => {
  for (const [size, w] of [['phone', 390], ['desktop', 1280]]){ const p = await open({ size }); await p.click('#bigStart'); await wait(600); const bad = [];
    for (const h of [540, 568, 595, 596, 600, 620, 635, 636, 640, 700, 760, 761, 780, 800, 820, 821, 844, 900]) for (const names of [false, true]){ await p.setViewportSize({ width: w, height: h });
      const room = await p.evaluate(n => { T.S.showNotes = n; document.getElementById('keyBox').style.display = n ? '' : 'none'; T.renderProgress(); const s = document.querySelector('#workoutView > section'); let m = 0;
        s.querySelectorAll('.progress-block *,#roundRow,.mini-box').forEach(e => { const r = e.getBoundingClientRect(); if (r.height && !e.closest('.prog-outer') && !e.closest('#roundsMenu')) m = Math.max(m, r.bottom); }); return Math.round(s.getBoundingClientRect().bottom - m); }, names); if (room < 8) bad.push(`${w}x${h} ${room}`); }
    assert.deepStrictEqual(bad, []); await p.done(); } });
/* ---------- design rules ---------- */
// every screen of the app, one after the other; fn(name) runs on each
const tour = async (p, fn) => {
  await fn('home'); await p.click('#sheetHandle'); await wait(450); await fn('sheet'); await p.click('#sheetClose'); await wait(450);
  await p.click('#settingsBtn'); await p.click('#tolHelpBtn'); await p.click('#voiceDdBtn'); await wait(300); await fn('settings'); await p.click('#settingsModal .range-open'); await wait(300); await fn('range'); await p.click('#rangeClose'); await p.click('#settingsClose');
  await p.evaluate(() => voice.follow(n => T.S.notes.indexOf(n) % 3 ? 5 : 90)); await setup(p, { bpm: 240, pattern: 'five', roundsWanted: 2 }); await p.click('#bigStart'); await phase(p, 'sing'); await wait(600); await fn('workout');
  await p.waitForSelector('#finalModal.open', { timeout: 30000 }); await p.click('#missWrap summary'); await wait(400); await fn('final'); await p.click('#finalClose'); await p.mouse.move(2, 2);
  await p.click('#historyBtn'); await wait(300); await fn('history'); await p.click('#historyClose'); await p.click('#quickBtn'); await wait(200); await p.click('#resetBtn'); await wait(2700); await fn('plan'); };
test('design: no emoji and no gradient decoration in the app', async () => {
  const src = require('fs').readFileSync(process.env.INDEX || require('path').join(__dirname, '..', 'index.html'), 'utf8').replace(/g\.fillText\('🎤'.*\n/, '');   // the installed app icon
  assert.deepStrictEqual([...new Set(src.match(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{2607}\u{2614}-\u{2615}\u{2699}\u{26A0}\u{26A1}\u{2700}-\u{27BF}\u{2B00}-\u{2BFF}\u{23E9}-\u{23FA}\u{25B6}]/gu) || [])], []);
  const grads = src.split('\n').filter(l => /(linear|radial)-gradient\(/.test(l) && !/\.track::before/.test(l)); assert.deepStrictEqual(grads, [], 'only the staff lines of the track'); });
test('design: text contrast is readable in all three themes', async () => {
  for (const theme of ['sunset', 'candy', 'studio']){ const p = await open({ ls: { 'wu-theme2': theme } }); const bad = new Set();
    await tour(p, async n => { for (const x of await p.evaluate(() => { const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); c.canvas.width = c.canvas.height = 1;
        const rgba = v => { c.clearRect(0, 0, 1, 1); c.fillStyle = v; c.fillRect(0, 0, 1, 1); const d = c.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; }, mix = (top, under) => under.map((u, i) => i < 3 ? top[i] * top[3] + u * (1 - top[3]) : 1);
        const lum = a => a.slice(0, 3).map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0), out = [];
        const top = document.querySelector('.modal.open') || (document.querySelector('#sheet.open')) || document.body;
        for (const e of top.querySelectorAll('*')){ if (![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue; const r = e.getBoundingClientRect(), cs = getComputedStyle(e); if (!r.width || !r.height || cs.visibility === 'hidden' || e.closest('[disabled],#toast,.countdown,script,style')) continue;
          const chain = []; for (let x = e; x; x = x.parentElement) chain.unshift(x); let bg = rgba(getComputedStyle(document.body).backgroundColor), op = 1; for (const x of chain){ const s = getComputedStyle(x); op *= +s.opacity; bg = mix(rgba(s.backgroundColor), bg); } if (op < .9) continue;
          const fg = mix(rgba(cs.color), bg), a = lum(fg), b = lum(bg), k = (Math.max(a, b) + .05) / (Math.min(a, b) + .05), big = parseFloat(cs.fontSize) >= 24 || (parseFloat(cs.fontSize) >= 18.6 && +cs.fontWeight >= 700);
          if (k < (big ? 3 : 4.5)) out.push(`${e.id || e.className || e.tagName} "${e.textContent.trim().slice(0, 14)}" ${k.toFixed(1)}`); }
        return out; })) bad.add(`${n}: ${x}`); });
    assert.deepStrictEqual([...bad], [], theme); await p.done(); } });
test('design: every control can be touched on a 44px area', async () => {
  const p = await open(); const bad = new Set();
  await tour(p, async n => { for (const x of await p.evaluate(() => [...(document.querySelector('.modal.open') || document.querySelector('#sheet.open') || document.body).querySelectorAll('button,summary,label.toggle')].filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && !e.disabled && !e.closest('[inert]')).map(e => {
      const r = e.getBoundingClientRect(), b = getComputedStyle(e, '::before'), x = b.position === 'absolute' ? Math.min(0, parseFloat(b.left) || 0) : 0; return [e.id || e.textContent.trim().slice(0, 14), Math.round(r.width - 2 * x), Math.round(r.height - 2 * x)]; }).filter(([, w, h]) => w < 44 || h < 44).map(a => a.join(' ')))) bad.add(`${n}: ${x}`); });
  assert.deepStrictEqual([...bad], []); await p.done(); });
test('design: first run is its own screen, one popup at a time, the home-screen offer waits for a finished warm-up', async () => {
  const p = await open({ ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', ls: { 'wu-voice': '', 'wu-a2hs-hide': '0' } });
  const count = () => p.evaluate(() => document.querySelectorAll('.modal.open').length);
  assert.deepStrictEqual([await count(), await p.isVisible('#welcomeModal'), await p.evaluate(() => document.getElementById('appRoot').inert)], [0, true, true]);
  await p.click('#welcomeModal .range-open'); assert.strictEqual(await count(), 1); await p.click('#rangeClose'); assert.deepStrictEqual([await count(), await p.isVisible('#welcomeModal')], [0, true]);
  await p.click('#boysGrid [data-id=tenor]'); await wait(1800); assert.deepStrictEqual([await count(), await p.isVisible('#welcomeModal'), await p.evaluate(() => document.getElementById('appRoot').inert)], [0, false, false]);
  await p.click('#settingsBtn'); await p.click('#settingsModal .range-open'); assert.strictEqual(await count(), 1); await p.click('#rangeClose'); assert.deepStrictEqual([await count(), await p.isVisible('#settingsModal')], [1, true]); await p.click('#settingsClose');
  await setup(p, { bpm: 240, pattern: 'down5', roundsWanted: 1 }); await p.click('#bigStart'); await p.waitForSelector('#finalModal.open', { timeout: 20000 }); assert.deepStrictEqual([await count(), await p.locator('#toast.show').count()], [1, 0]);
  await p.click('#finalClose'); await p.waitForSelector('#a2hsModal.open', { timeout: 4000 }); assert.strictEqual(await count(), 1); await p.done(); });
test('design: nothing moves while loading or between the states of a workout', async () => {
  for (const names of [false, true]){ const p = await open(); await setup(p, { showNotes: names, bpm: 200, pattern: 'five', roundsWanted: 2 });
    await p.evaluate(on => { document.getElementById('keyBox').style.display = on ? '' : 'none'; T.renderProgress(); }, names);
    const box = ids => p.evaluate(ids => ids.map(i => { const r = document.querySelector(i).getBoundingClientRect(); return [i, Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)].join(' '); }), ids);
    const HOME = ['#settingsBtn', '#appHeader h1', '#bigStart', '#quickBtn'], a = await box(HOME);
    await p.evaluate(() => { for (const [i, t] of [['#pianoBadge', 'פסנתר סינתטי'], ['#micBadge', 'אין גישה למיקרופון']]){ const e = document.querySelector(i); e.textContent = t; e.hidden = false; } }); assert.deepStrictEqual(await box(HOME), a, 'status text');
    await p.evaluate(() => { for (const i of ['#pianoBadge', '#micBadge']) document.querySelector(i).hidden = true; voice.follow(0); });
    await p.evaluate(() => { window.seen = new Set(); const f = () => { requestAnimationFrame(f); if (document.body.classList.contains('in-workout') && !document.querySelector('.modal.open')) for (const i of ['#appHeader h1', '#resetBtn', '#track', '#roundRow']){ const r = document.querySelector(i).getBoundingClientRect(); seen.add([i, Math.round(r.y), Math.round(r.height)].join(' ')); } }; f(); });
    await p.click('#bigStart'); await phase(p, 'sing'); await wait(500); await p.click('#pauseBtn'); await wait(300); await p.click('#pauseBtn'); await p.waitForSelector('#finalModal.open', { timeout: 40000 });
    const seen = await p.evaluate(() => [...window.seen].sort()); assert.strictEqual(seen.length, 4, `names ${names}: ${seen.join(' | ')}`); await p.done(); } });
for (const size of Object.keys(SIZES)) test(`screens (${size}): no errors, no sideways scroll, nothing cut`, async () => {
  const p = await open({ size, ls: { 'wu-voice': '' } }); const ok = async n => { const r = await p.evaluate(() => { const w = innerWidth, out = [...document.querySelectorAll('button')].filter(b => b.offsetParent && !b.closest('#sheet:not(.open)') && getComputedStyle(b).visibility !== 'hidden').filter(b => { const r = b.getBoundingClientRect(); return r.left < -1 || r.right > w + 1; }).map(b => b.id || b.textContent); return [document.documentElement.scrollWidth <= w, out]; }); assert.deepStrictEqual(r, [true, []], n); if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${size}-${n}.png` }); };
  await wait(500); await ok('welcome'); await p.click('#boysGrid [data-id=tenor]'); await wait(700); await ok('home'); await p.click('#sheetHandle'); await wait(500); await ok('sheet'); await p.click('.pattern-btn[data-id=five]'); await p.click('#sheetClose'); await wait(500);
  await p.click('#settingsBtn'); await wait(400); await ok('settings'); await p.click('#settingsClose'); await p.click('#historyBtn'); await wait(400); await ok('history'); await p.click('#historyClose');
  await p.evaluate(() => { voice.follow(0); T.S.showNotes = true; }); await setup(p, { bpm: 240, roundsWanted: 2 }); await p.click('#bigStart'); await phase(p, 'sing'); await wait(700); await ok('workout'); await p.waitForSelector('#finalModal.open', { timeout: 30000 }); await wait(500); await ok('final'); await p.click('#finalClose'); await p.click('#quickBtn'); await wait(300); await p.click('#resetBtn'); await wait(400); await ok('home-plan');
  assert.deepStrictEqual(p.errors, []); await p.done(); });

(async () => {
  const list = tests.filter(([n]) => !process.argv[2] || n.includes(process.argv[2])), fails = []; let i = 0;
  await Promise.all(Array.from({ length: +process.env.JOBS || (process.env.SIZE === 'desktop' ? 1 : 3) }, async () => { while (i < list.length){ const [n, fn] = list[i++];
    try { await fn(); console.log('ok   ' + n); } catch (e){ fails.push(n); console.log('FAIL ' + n + '\n       ' + String(e.message).split('\n').slice(0, 9).join('\n       ')); } } }));
  await close(); console.log(`\n${list.length - fails.length}/${list.length} passed`); process.exit(fails.length ? 1 : 0);
})();
