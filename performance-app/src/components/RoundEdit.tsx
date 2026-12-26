import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, mutateRound } from '../lib/db'
import { localDay } from '../lib/backup'
import type { GameId, Partner, Round } from '../lib/types'
import Sheet from './Sheet'
import { GamePicker, LevelNotice, PartnerEditor, PlayingHandicap, TeePicker, draftOf, parseHcp, readPartners, showHcp, suggestHcp, useIndex } from './RoundSetup'
import { Button, Field, Notice, inputCls } from './ui'

const keep = (p: Partner | undefined) => (p ? { strokes: p.strokes, ...(p.picked ? { picked: p.picked } : {}) } : {})

/** Change what was set when the round started: date, name, tee, handicap, game and players. Scores are kept. */
export default function RoundEdit({ round, onClose }: { round: Round; onClose: () => void }) {
  const course = useLiveQuery(async () => (round.courseId ? await db.courses.get(round.courseId) : undefined), [round.courseId])
  const [name, setName] = useState(round.courseName)
  const [date, setDate] = useState(localDay(round.playedAt))
  const [tee, setTee] = useState(round.tee)
  const [hcp, setHcp] = useState(showHcp(round.playing))
  const [game, setGame] = useState<GameId>(round.game ?? 'stroke')
  const [players, setPlayers] = useState((round.partners ?? []).map(draftOf))
  const [err, setErr] = useState<string | null>(null)
  // As it was when this opened: only what was changed here is saved, so a sync meanwhile is not undone.
  const [was] = useState({ round, tee, players })
  const { index, from } = useIndex()
  const par = round.holes.reduce((s, h) => s + h.par, 0)
  const suggested = suggestHcp(index, tee, par, round.holesCount)
  // A handicap that came from the old tee follows the new one; a typed one stays, with the new one offered beside it.
  const changeTee = (t: Round['tee']) => {
    if (suggested != null && hcp === showHcp(suggested)) setHcp(showHcp(suggestHcp(index, t, par, round.holesCount)))
    setTee(t)
  }

  const save = async () => {
    const mine = parseHcp(hcp)
    if (mine === undefined) return setErr('Your course handicap must be a whole number (use + for a plus handicap).')
    const flight = readPartners(players)
    if (flight.error) return setErr(flight.error)
    if (name.trim().length < 2) return setErr('Give the round a name.')
    const gone = (round.partners ?? []).filter(p => (p.strokes.some(s => s != null) || p.picked?.length) && !flight.list.some(x => x.id === p.id))
    if (gone.length && !confirm(`Remove ${gone.map(p => p.name).join(' and ')} and their scores from this round?`)) return
    await mutateRound(round.id, r => {
      const [y, m, d] = date.split('-').map(Number)
      const at = new Date(r.playedAt)
      if (date && localDay(r.playedAt) !== date) at.setFullYear(y, m - 1, d)
      const next: Round = {
        ...r,
        courseName: name === was.round.courseName ? r.courseName : name.trim().slice(0, 80),
        playedAt: date === localDay(was.round.playedAt) ? r.playedAt : at.toISOString(),
        playing: hcp === showHcp(was.round.playing) ? r.playing : mine,
        game: game === (was.round.game ?? 'stroke') ? r.game : game,
        partners: players === was.players ? r.partners : flight.list.map(p => ({ ...p, strokes: r.holes.map(() => null), ...keep(r.partners?.find(x => x.id === p.id)) })),
      }
      if (tee !== was.tee) next.tee = tee
      if (!next.tee) delete next.tee
      if (!next.partners?.length) delete next.partners
      return next
    })
    onClose()
  }

  return (
    <Sheet title="Round details" onClose={onClose}>
      <div className="space-y-4">
        <Field label="Course or name"><input className={inputCls} value={name} maxLength={80} onChange={e => setName(e.target.value)} /></Field>
        <Field label="Date"><input type="date" className={inputCls} value={date} max={localDay(new Date().toISOString())} onChange={e => e.target.value && setDate(e.target.value)} /></Field>
        <Field label="Tee" group><TeePicker course={course} value={tee} onChange={changeTee} /></Field>
        <PlayingHandicap text={hcp} onText={setHcp} suggested={suggested} from={from} />
        <Field label="Game" group><GamePicker value={game} onChange={setGame} players={players.length + 1} /></Field>
        <Field label="Playing with" group><PartnerEditor value={players} onChange={setPlayers} /></Field>
        <LevelNotice game={game} mine={hcp} players={players} />
        {err && <Notice tone="error">{err}</Notice>}
        <Button variant="primary" className="w-full" onClick={save}>Save</Button>
      </div>
    </Sheet>
  )
}
