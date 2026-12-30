import type { Beat } from './story'
import { pages } from './story'
import { Seal } from './Insignia'

const exhibits = new Map<Beat, 'ledger'|'next'|'promise'|'holes'|'wax'>([
  [pages[3].intro[0],'ledger'], [pages[3].outro[0],'next'],
  [pages[5].intro[0],'wax'], [pages[5].outro[1],'promise'],
  [pages[6].intro[1],'promise'], [pages[7].intro[1],'holes'],
])

/** Cut to the evidence Ren is reading, in pace with the recorded lines. */
export function Archive({beat}:{beat:Beat}) {
  const type=exhibits.get(beat)
  if (!type) return null
  const census=type==='ledger'||type==='next'
  return <div className="mf-archive" aria-hidden="true">
    <div className={'mf-folio mf-'+type}>
      <div className="mf-paper">
        {census ? <>
          <header><Seal size={30}/>{type==='ledger'?'Winter census':'Tomorrow at dawn'}</header>
          {(type==='ledger'?['Ira','The baker','The watchman']:['Ren','The bell ringer','The wick seller']).map((label,i)=>
            <div key={label}><span>{type==='ledger'?['001','002','003'][i]:['713','714','715'][i]}</span>
              <i>{label}</i>{type==='ledger'&&<s/>}</div>)}
          <footer>{type==='ledger'?'712 names   /   712 sentries':'By order of the Relay'}</footer>
        </> : type==='promise' ? <>
          <p>If you ever get lost,<br/>I promise to take<br/>your place.</p>
          <svg width="84" height="58" viewBox="0 0 120 80" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M37 61L40 12Q28 5 15 14T16 33L36 37L8 63M52 49Q80 42 68 38T51 50Q52 61 75 54M82 38L80 56Q93 32 103 36L105 58"/>
          </svg>
        </> : type==='holes' ? <div className="mf-code"><i/><i/><i/></div> :
          <div className="mf-riven" key="seal"><span><Seal size={60}/></span><span><Seal size={60}/></span></div>}
      </div>
    </div>
  </div>
}
