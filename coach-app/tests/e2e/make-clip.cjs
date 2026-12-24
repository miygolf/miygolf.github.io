/* Makes test videos of the illustrated golfer, with a click at impact, so the whole app can be tested without anybody's real video. */
const { chromium } = require('playwright'), { buildSync } = require('esbuild'), { execFileSync } = require('child_process'), fs = require('fs'), path = require('path')
const root = path.join(__dirname, '../..')
module.exports = async (out, view, mods, fps = 60) => {
  const js = buildSync({ stdin: { resolveDir: path.join(root, 'src/figure'), loader: 'ts', contents: `
import { drawFigure } from './draw.ts'; import { at, joints, swing, TIMES } from './rig.ts'; import { putt } from './scenes.ts'
window.END = TIMES.end; window.HIT = TIMES.impact
window.shot = (t, view, mods) => { const v = document.querySelector('canvas'), c = v.getContext('2d'); v.width = 540; v.height = 960
  c.fillStyle = '#9fb7c9'; c.fillRect(0, 0, 540, 620); c.fillStyle = '#4c7a45'; c.fillRect(0, 620, 540, 340)
  c.filter = 'none'; drawFigure(c, joints(at(mods.putt == null ? swing(mods) : putt(mods.putt), t)), 540, 960, { view, tall: 2.3, ground: false }); 
  const n = Math.round(t * 1000); for (let b = 0; b < 12; b++) { c.fillStyle = n >> b & 1 ? '#fff' : '#000'; c.fillRect(b * 45, 0, 45, 40) }   // the time, so the test tracker knows where the body is
  return v.toDataURL('image/jpeg', .9).split(',')[1] }` }, bundle: true, write: false }).outputFiles[0].text
  const b = await chromium.launch(), p = await b.newPage(), dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'clip-'))
  await p.setContent('<canvas></canvas>'); await p.addScriptTag({ content: js })
  let [end, hit] = await p.evaluate(() => [END, HIT]); let n = 0; if (mods.putt != null) { end = 2.6; hit = 1.6 }
  for (let t = 0; t < end; t += 1 / fps) fs.writeFileSync(path.join(dir, String(n++).padStart(4, '0') + '.jpg'), Buffer.from(await p.evaluate(([t, v, m]) => shot(t, v, m), [t, view, mods]), 'base64'))
  await b.close(); const once = n; for (let k = 1; k < (mods.times || 1); k++) for (let i = 0; i < once; i++) fs.copyFileSync(path.join(dir, String(i).padStart(4, '0') + '.jpg'), path.join(dir, String(n++).padStart(4, '0') + '.jpg'))
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(fps), '-i', path.join(dir, '%04d.jpg'), '-f', 'lavfi', '-i', `aevalsrc='0.002*random(0)+0.9*between(mod(t,${end}),${hit},${hit + 0.012})*sin(9000*t)':s=16000:d=${end * (mods.times || 1)}`, '-c:v', 'libvpx', '-b:v', '3M', '-g', '10', '-c:a', 'libopus', '-shortest', out])
  fs.rmSync(dir, { recursive: true })
}
if (require.main === module) module.exports(process.argv[2], process.argv[3] || 'face', JSON.parse(process.argv[4] || '{}'))
