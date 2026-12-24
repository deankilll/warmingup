// node build.cjs → warmingup-v<version>.html: index.html with everything in lib/ packed inside, for opening or sending as one file
const fs = require('fs'), path = require('path'), at = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
let h = at('index.html'); const v = /const VERSION = '([\d.]+)'/.exec(h)[1];
const swap = (a, b) => { if (h.split(a).length !== 2) throw new Error('not found once: ' + a); h = h.replace(a, () => b); };
const js = at('lib/tone.js'); if (/<\/script/i.test(js)) throw new Error('tone.js contains </script');
swap('<link rel="stylesheet" href="lib/tailwind.css">', '<style>' + at('lib/tailwind.css') + '</style>');
swap('<script src="lib/tone.js"></script>', '<script>' + js + '</script>');
swap("import('./lib/pitchy.js')", "import('data:text/javascript;base64," + Buffer.from(at('lib/pitchy.js')).toString('base64') + "')");
fs.writeFileSync(path.join(__dirname, `warmingup-v${v}.html`), h); console.log(`warmingup-v${v}.html`);
