import type { Run, Weapon } from './contract'
import { WEAPONS } from './weapons'
import type { Choice } from './story'

export interface Journal {
  scores: number[]
  /** Best solo score for each guardian, then the three-fight gauntlet. */
  duels?: number[]
  weapon?: Weapon
  ultra?: boolean
  enhancing?: boolean
  seals?: number[]
  reported?: string[]
  ending?: Choice
  pending?: 'outro' | 'choice' | 'closed'
  storyMode: boolean
  coach: boolean
  guided?: boolean
  roadButtons?: boolean
  leftHand?: boolean
}

// Achievements accumulate across replays and across tabs. These seals
// are local to the campaign and have no bearing on shared profile medals.
export function runSeals(r: Pick<Run,'damage'|'totalMarks'|'marks'|'perfects'>) {
  return (r.damage===0?1:0) | (r.totalMarks>0 && r.marks===r.totalMarks?2:0) | (r.perfects>0?4:0)
}

export function countSeals(journal:Journal) {
  return (journal.seals ?? []).reduce((n,mask)=>n+(mask&1)+((mask>>1)&1)+((mask>>2)&1),0)
}

export function journalKey(userId?: string) {
  return 'shadow-runner:last-dispatch:v1:' + (userId ?? 'guest')
}

export function readJournal(key: string): Journal {
  return readStoredJournal(key) ?? { scores: [], storyMode: false, coach: true }
}

export function readStoredJournal(key: string): Journal | undefined {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (!Array.isArray(data?.scores)) return undefined
    const scores: number[] = []
    for (const score of data.scores.slice(0, 10)) {
      if (!Number.isSafeInteger(score) || score < 0) break
      scores.push(score)
    }
    return {
      duels:duelRecords(data.duels),
      seals:scores.map((_,i)=>{
        const mask=data.seals?.[i]
        return Number.isInteger(mask) && mask>=0 && mask<8 ? mask : 0
      }),
      reported: Array.isArray(data.reported) ? medalIds(scores.length).filter(id=>data.reported.includes(id)) : [],
      enhancing:data.enhancing===true,
      ultra: typeof data.ultra==='boolean' ? data.ultra : undefined,
      weapon:WEAPONS.find(w=>w.id===data.weapon && scores.length>=w.unlock)?.id,
      guided:data.guided===true,
      roadButtons:data.roadButtons===true, leftHand:data.leftHand===true,
      scores, storyMode: data.storyMode === true, coach: data.coach !== false,
      pending: scores.length === 10 && ['outro', 'choice', 'closed'].includes(data.pending) ? data.pending : undefined,
      ending: scores.length === 10 && ['deliver', 'keep'].includes(data.ending) ? data.ending : undefined,
    }
  } catch { return undefined }
}

function duelRecords(data?: number[]) {
  return Array.from({length:4},(_,i)=>{
    const score=data?.[i]
    return typeof score==='number' && Number.isSafeInteger(score) && score>0 ? score : 0
  })
}

function medalIds(count: number) {
  return count ? ['tutorial', ...Array.from({length:count},(_,i)=>'level-'+(i+1))] : []
}

export function mergeJournal(disk: Journal, current: Journal, change: Partial<Journal>): Journal {
  const scores = disk.scores.slice()
  for (const other of [current.scores, change.scores ?? []]) {
    other.forEach((score,i)=>{ scores[i] = Math.max(scores[i] ?? 0,score) })
  }
  return {
    ...current, ...change, scores,
    duels:duelRecords(disk.duels).map((v,i)=>Math.max(v,current.duels?.[i]??0,change.duels?.[i]??0)),
    enhancing:change.enhancing ?? disk.enhancing ?? current.enhancing,
    ultra:change.ultra ?? disk.ultra ?? current.ultra,
    weapon:change.weapon ?? disk.weapon ?? current.weapon,
    coach:change.coach ?? disk.coach,
    guided:change.guided ?? disk.guided ?? current.guided,
    roadButtons:change.roadButtons ?? disk.roadButtons ?? current.roadButtons,
    leftHand:change.leftHand ?? disk.leftHand ?? current.leftHand,
    storyMode:change.storyMode ?? disk.storyMode,
    pending:change.pending ?? disk.pending ?? current.pending,
    seals:scores.map((_,i)=>(disk.seals?.[i]??0)|(current.seals?.[i]??0)|(change.seals?.[i]??0)),
    ending:change.ending ?? disk.ending ?? current.ending,
    reported:[...new Set([...(disk.reported ?? []),...(current.reported ?? []),...(change.reported ?? [])])],
  }
}

// A 3D run has different pickups, opponents and scoring. Its completion may
// award the existing badge, but must never change the classic level totals.
export function syncMedals(
  account: string | undefined, game: {journal:Journal, save:(change:Partial<Journal>)=>void},
  report: (payload:{levelId:string})=>Promise<boolean>, refresh: ()=>Promise<unknown>,
  hostname = location.hostname,
) {
  let closed = false
  const busy = new Set<string>()
  const flush = () => {
    if (!account || closed || ['127.0.0.1','localhost'].includes(hostname)) return
    const ids = medalIds(game.journal.scores.length).filter(id=>!busy.has(id) && !game.journal.reported?.includes(id))
    if (!ids.length) return
    void Promise.all(ids.map(async levelId=>{
      busy.add(levelId)
      try { return await report({levelId}) ? levelId : null }
      catch { return null }
    })).then(done=>{
      ids.forEach(id=>busy.delete(id))
      const reported = done.filter((id): id is string => Boolean(id))
      if (closed || !reported.length) return
      game.save({reported})
      void refresh().catch(()=>undefined)
    })
  }
  return {flush, close:()=>{ closed=true }}
}

export function completed(journal: Journal, chapter: number, score: number): Journal {
  if (chapter > journal.scores.length || chapter < 0 || chapter >= 10) return journal
  const scores = journal.scores.slice()
  scores[chapter] = Math.max(scores[chapter] ?? 0, score)
  return { ...journal, scores }
}
