/* Stands in for the body tracking model in tests: reads the time code on the picture and answers with the illustrated golfer's true joints.
   Everything else (video reading, sound, analysis, screens, cloud) is the real app. The real model is checked by hand on real clips. */
const { buildSync } = require('esbuild'), path = require('path')
module.exports = (view, mods) => buildSync({ stdin: { resolveDir: path.join(__dirname, '../../src/figure'), loader: 'ts', contents: `
import { at, flat, joints, swing } from './rig.ts'; import { putt } from './scenes.ts'
const O = ['nose','nose','nose','nose','nose','nose','nose','earL','earR','nose','nose','shL','shR','elL','elR','haL','haR','haL','haR','haL','haR','haL','haR','hipL','hipR','knL','knR','anL','anR','heL','heR','toL','toR'], mods = ${JSON.stringify(mods)}, track = mods.putt == null ? swing(mods) : putt(mods.putt)
export const PoseLandmarker = { createFromOptions: async () => ({ detectForVideo(cv) {
  const d = cv.getContext('2d').getImageData(0, 12, cv.width, 1).data; let n = 0
  for (let b = 0; b < 12; b++) if (d[Math.round((b + .5) * cv.width / 12) * 4] > 128) n |= 1 << b
  const j = joints(at(track, n / 1000)), ar = cv.width / cv.height
  return { landmarks: [O.map(k => { const [x, y] = flat(j[k], '${view}', ar, 2.3); return { x: x / ar, y, z: 0, visibility: .95 } })], worldLandmarks: [O.map(k => ({ x: j[k][0], y: .86 - j[k][1], z: -j[k][2] }))] }
} }) }` }, bundle: true, write: false, format: 'esm' }).outputFiles[0].text
