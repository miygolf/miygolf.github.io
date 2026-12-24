/* Named faults. Each one needs a pattern in the measures that goes past the golfer's own guide range.
   A swing that only looks different from a tour player's is never enough. */
import { MEASURES } from './measures.ts'
import { severity } from './score.ts'
import type { Fault, Measured, Miss, Player, PosKey } from './types.ts'

export interface FaultInfo {
  name: string; at: PosKey; signs: [key: string, side: 'low' | 'high', weight: number][]
  what: string; why: string[]; effect: string; fix: string; feel: string; drill: string; misses: Miss[]; weight: number
}
export const FAULTS: Record<string, FaultInfo> = {
  reverse_pivot: { name: 'Reverse pivot', at: 'top', signs: [['tiltTop', 'low', 1.2], ['headBack', 'low', 1], ['sway', 'low', 1]], weight: 1.25,
    what: 'Your weight goes towards the target in the backswing, when it should load on the trail side.',
    why: ['Trying to keep the head perfectly still', 'Lifting the arms instead of turning', 'Tight hips or upper back'],
    effect: 'You have nothing left to push with, so you lose distance. Contact goes fat or thin.', fix: 'Turn over your trail leg and feel pressure inside the trail foot at the top.', feel: 'Lead shoulder over the trail foot.', drill: 'load', misses: ['fat', 'thin', 'short', 'slice'] },
  sway: { name: 'Sway', at: 'top', signs: [['sway', 'high', 1.3], ['headBack', 'high', 0.8], ['kneeTop', 'high', 0.6]], weight: 1.05,
    what: 'Your hips slide away from the target in the backswing instead of turning.',
    why: ['Trying too hard to shift weight', 'Trail hip that does not turn easily', 'Stance too narrow for the club'],
    effect: 'You must slide back in time to reach the ball, so the bottom of your swing moves around.', fix: 'Turn the trail hip behind you and keep the trail knee over the foot.', feel: 'Close a car door with your back pocket.', drill: 'gate', misses: ['fat', 'thin'] },
  hanging_back: { name: 'Hanging back', at: 'impact', signs: [['hipShift', 'low', 1.3], ['hipDrive', 'low', 1], ['finish', 'low', 0.9], ['tiltImpact', 'high', 0.9]], weight: 1.3,
    what: 'Your weight stays on the trail side when you hit.',
    why: ['Trying to lift the ball into the air', 'Shoulders starting the downswing', 'Not loading in the backswing, so nothing to move'],
    effect: 'The club reaches the ground before the ball. Shots come out fat, thin or weak.', fix: 'Step into the lead foot first, then turn.', feel: 'Press down, don\'t lift.', drill: 'step', misses: ['fat', 'thin', 'short', 'push'] },
  lateral: { name: 'Too much slide', at: 'impact', signs: [['hipShift', 'high', 1.2], ['headThrough', 'high', 1], ['hipDrive', 'high', 0.8], ['finish', 'high', 0.6]], weight: 1,
    what: 'Your body moves a long way past the ball before you hit it.',
    why: ['Pushing sideways instead of turning', 'Lead hip not clearing', 'Starting the backswing with weight already forward'],
    effect: 'The club is left behind, and your hands have to save the shot. Blocks and hooks follow.', fix: 'Let the lead leg straighten and turn the lead hip back.', feel: 'Lead pocket goes back, not forward.', drill: 'wall', misses: ['push', 'hook', 'thin'] },
  early_extension: { name: 'Early extension', at: 'downswing', signs: [['hipsIn', 'high', 1.3], ['hipsInDown', 'high', 1.1]], weight: 1.3,
    what: 'Your hips move towards the ball on the way down.',
    why: ['Hips that do not turn easily', 'Weight in the toes at setup', 'Club coming down steep, so the body makes room'],
    effect: 'The arms run out of space. You block it, hook it, or hit the heel.', fix: 'Keep your backside back while the hips turn.', feel: 'Swap cheeks on the wall.', drill: 'wall', misses: ['push', 'hook', 'thin'] },
  posture: { name: 'Loss of posture', at: 'impact', signs: [['standUp', 'high', 1.2], ['standDown', 'high', 1], ['standThrough', 'high', 0.7], ['bendTop', 'low', 0.9], ['bendTop', 'high', 0.8]], weight: 1.15,
    what: 'The bend you set at address changes during the swing.',
    why: ['Standing too far from or too close to the ball', 'Weak or tired middle body', 'Trying to help the ball up'],
    effect: 'The club changes height with you, so strikes go thin or off the toe and heel.', fix: 'Keep your chest over the ball until it has gone.', feel: 'Chest looks at the ball through impact.', drill: 'cushion', misses: ['thin', 'slice', 'push'] },
  over_top: { name: 'Over-the-top movement', at: 'transition', signs: [['handPath', 'high', 1.3], ['tiltImpact', 'low', 0.8]], weight: 1.2,
    what: 'Your hands or shoulders move out towards the ball first when you start down.',
    why: ['Upper body starts the downswing', 'Hitting hard from the top', 'Lower body waiting'],
    effect: 'The club tends to cut across the ball: pulls, and slices with the longer clubs.', fix: 'Let the hips start while the arms drop.', feel: 'Back to the target for longer.', drill: 'pump', misses: ['slice', 'pull'] },
  sequence: { name: 'Poor sequencing', at: 'transition', signs: [['sequence', 'low', 1.2], ['tempo', 'low', 0.8], ['tempo', 'high', 0.8]], weight: 1,
    what: 'The parts of the downswing start in the wrong order or at the wrong pace.',
    why: ['Rushing from the top', 'Arms doing the work of the legs', 'Backswing too quick to load'],
    effect: 'Speed is spent before the ball, and timing changes from swing to swing.', fix: 'Smooth to the top, then let the lower body go first.', feel: 'One, two, three... one.', drill: 'tempo', misses: ['short', 'pull', 'slice'] },
  head: { name: 'Too much head movement', at: 'impact', signs: [['headUp', 'high', 1.1], ['headUp', 'low', 1], ['headTop', 'high', 0.8], ['headTop', 'low', 0.8], ['headBack', 'high', 0.7], ['headThrough', 'low', 0.7]], weight: 0.95,
    what: 'Your head changes height or drifts more than your body needs.',
    why: ['Body losing its bend', 'Looking up early', 'Dipping to create power'],
    effect: 'The bottom of the swing follows your head. Expect topped, thin and fat shots.', fix: 'Turn around your spine and keep the same height to impact.', feel: 'Hat brushes the same shelf all the way.', drill: 'cushion', misses: ['thin', 'fat'] },
  chicken_wing: { name: 'Chicken wing', at: 'follow', signs: [['leadArmThrough', 'high', 1.2]], weight: 0.9,
    what: 'Your lead elbow folds and points away straight after the ball.',
    why: ['Body stops turning', 'Holding the face open to stop a hook', 'Steep downswing'],
    effect: 'The face stays open and speed leaks: weak slices and thin shots.', fix: 'Keep turning and let both arms stay long past the ball.', feel: 'Shake hands with the target.', drill: 'glove', misses: ['slice', 'short', 'thin'] },
  collapse: { name: 'Lead arm folding at the top', at: 'top', signs: [['leadArmTop', 'high', 1]], weight: 0.6,
    what: 'Your lead arm bends a lot at the top of the swing.',
    why: ['Arms carry on after the body stops turning', 'Tight chest or shoulders'], effect: 'The swing gets long without more power and is harder to time.', fix: 'Stop the arms when the shoulders stop.', feel: 'Wide, short, loaded.', drill: 'glove', misses: ['short', 'fat'] },
  balance: { name: 'Poor balance', at: 'finish', signs: [['finish', 'low', 0.8], ['finishTall', 'high', 1.1], ['hold', 'high', 1]], weight: 0.85,
    what: 'You are not steady at the end of the swing.',
    why: ['Swinging faster than you can control', 'Weight in the toes or heels at setup', 'Not turning all the way through'],
    effect: 'If the finish moves, the strike moved too.', fix: 'Finish on the lead foot and hold it.', feel: 'Pose for a photo.', drill: 'hold', misses: ['fat', 'thin', 'push', 'pull'] },
  setup: { name: 'Setup out of shape', at: 'address', signs: [['bend', 'low', 1], ['bend', 'high', 1], ['knee', 'low', 0.7], ['knee', 'high', 0.8], ['stance', 'low', 0.8], ['stance', 'high', 0.8], ['tiltSetup', 'low', 0.8], ['tiltSetup', 'high', 0.7]], weight: 1.1,
    what: 'Something in your starting position makes the rest of the swing harder.',
    why: ['Habit that crept in', 'Club length does not suit you', 'Alignment copied from someone with a different body'],
    effect: 'The body has to fix the setup during the swing, and it does it differently each time.', fix: 'Build the same setup before every ball.', feel: 'Balanced under the laces, arms hanging.', drill: 'posture', misses: ['fat', 'thin', 'slice', 'hook'] },
  putt_body: { name: 'Body moving in the stroke', at: 'impact', signs: [['puttHead', 'high', 1.2], ['puttHips', 'high', 1]], weight: 1.2,
    what: 'Your head or hips move while the putter is moving.', why: ['Watching the putter head', 'Looking for the ball too soon'],
    effect: 'The putter face and strike point change, so distance control goes.', fix: 'Still from the chest down until the ball has gone.', feel: 'Listen for the ball, don\'t look.', drill: 'putt', misses: [] },
  putt_tempo: { name: 'Uneven putting tempo', at: 'top', signs: [['puttTempo', 'low', 1], ['puttTempo', 'high', 1]], weight: 1,
    what: 'Your backstroke and through-stroke do not match.', why: ['Backstroke too long, then slowing down', 'Jabbing at short putts'],
    effect: 'Speed is hard to repeat.', fix: 'Let the putter swing twice as long going back as coming to the ball.', feel: 'Tick... tock.', drill: 'putt', misses: [] },
}

export function findFaults(ms: Measured[], player: Player): Fault[] {
  const out: (Fault & { rank: number })[] = []
  for (const [id, f] of Object.entries(FAULTS)) {
    const hits = f.signs.flatMap(([key, side, w]) => { const m = ms.find(x => x.key === key && x.side === side); return m ? [{ m, w, s: severity(m) * w }] : [] })
    if (!hits.length) continue
    hits.sort((a, b) => b.s - a.s)
    /* one clear sign, or two weaker signs that agree */
    let sev = hits[0].s + (hits[1]?.s ?? 0) * 0.5
    /* estimates alone never outrank something that was seen directly */
    if (hits.every(h => MEASURES[h.m.key].kind === 'estimated')) sev = Math.min(sev, 1)
    if (sev < 0.5 || severity(hits[0].m) < 0.3) continue
    const confidence = hits.reduce((s, h) => s + h.m.confidence * h.s, 0) / hits.reduce((s, h) => s + h.s, 0)
    const fitsMiss = !!player.miss && f.misses.includes(player.miss)
    const at = MEASURES[hits[0].m.key].at
    out.push({ id, sev: Math.round(Math.min(sev, 2) * 100) / 100, confidence: Math.round(confidence * 100) / 100, at,
      seen: hits.map(h => ({ key: h.m.key, value: h.m.value })), fitsMiss, rank: Math.min(sev, 1.6) * f.weight * confidence * (fitsMiss ? 1.25 : 1) })
  }
  return out.sort((a, b) => b.rank - a.rank).map(({ rank: _, ...f }) => f)
}
