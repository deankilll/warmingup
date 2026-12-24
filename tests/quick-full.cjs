// The whole quick warm-up in real time (about 5 minutes): node tests/quick-full.cjs   (SIZE=desktop for the wide screen)
const { open, close, wait } = require('./harness.cjs');
(async () => {
  const p = await open(); await p.evaluate(() => voice.follow(() => 15 * Math.sin(performance.now() / 90)));   // vibrato of 15 cents
  const t0 = Date.now(), out = []; await p.click('#quickBtn');
  for (let i = 0; i < 5; i++){
    if (i === 2){ await p.waitForFunction(() => T.S.results.length === 2 && T.S.phase === 'sing' && T.S.current === 2, null, { timeout: 9e4 }); await p.evaluate(() => leave()); await wait(2000); await p.evaluate(() => comeBack()); await p.click('#pauseBtn'); }
    await p.waitForSelector('#finalModal.open', { timeout: 15e4 }); out.push(await p.evaluate(() => ({ ex: T.S.pattern, rounds: T.S.results.length, hits: T.S.results.map(r => r.hits + '/' + r.total).join(' '), roots: T.S.results.map(r => r.key.split(' ')[0]).join(' '), bias: document.getElementById('finalBias').textContent })));
    if (i < 4) await p.click('#planNextBtn'); }
  console.log(process.env.SIZE || 'phone', Math.round((Date.now() - t0) / 1000) + ' s', JSON.stringify(out, null, 1), 'history', await p.evaluate(() => T.readHistory().length), 'errors', p.errors); await close();
  process.exit(out.length === 5 && out.every(o => o.hits.split(' ').every(h => { const [a, b] = h.split('/'); return +a >= b - 1; })) && !p.errors.length ? 0 : 1);
})();
