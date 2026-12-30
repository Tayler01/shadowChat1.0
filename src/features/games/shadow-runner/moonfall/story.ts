export type Shot = 'letter' | 'eyes' | 'guard' | 'flight' | 'crossing' | 'oath' | 'answer' | 'dawn' | 'chorus' | 'buckle'
  | 'home' | 'heart' | 'carry'
export type Beat = readonly [shot: Shot, voice: string, line: string]
export type Choice = 'deliver' | 'keep'
export type Phase = 'loading' | 'pit' | 'challenge' | 'duel' | 'verdict' | 'error' | 'title' | 'guide' | 'armory' | 'map' | 'intro' | 'running' | 'paused' | 'defeat' | 'outro' | 'won' | 'choice' | 'ending' | 'credits'
type Page = { sky: 'night' | 'eclipse' | 'dawn', intro: Beat[], outro: Beat[] }

export const pages: Page[] = [
  {
    sky: 'night',
    intro: [
      ['letter', 'Ren', 'My sister’s last letter arrived seven years after her funeral.'],
      ['eyes', 'Ira  /  Postmarked tonight', 'Ren. Two knocks if you can hear me. Just like when we were small.'],
      ['guard', 'Ren', 'The address was a number. I found it on the guard at East Gate.'],
    ],
    outro: [
      ['oath', 'Ren', 'I knocked twice on the brass.'],
      ['answer', 'East Gate  /  01', 'One soft knock came back.'],
    ],
  }, {
    sky: 'night',
    intro: [
      ['flight', 'Ren', 'All the lanterns in the market lit at once. A voice came out of each one.'],
      ['letter', 'Ira', 'Take the letter to the Spire before sunrise. Don’t let them read it aloud.'],
    ],
    outro: [
      ['crossing', 'Ren', 'At the last stall I heard the baker calling his prices.'],
      ['guard', 'Ren', 'They buried him beside Ira.'],
    ],
  }, {
    sky: 'night',
    intro: [
      ['flight', 'Ren', 'I used to race her across the ivy. She always gave me a head start.'],
      ['guard', 'Ira', 'If a guard reaches for you, strike the seal. You’ll give someone their voice back.'],
    ],
    outro: [
      ['answer', 'A freed voice', 'Third shelf. Bell Tower. Find the roll of the dead.'],
    ],
  }, {
    sky: 'night',
    intro: [
      ['letter', 'Archive  /  Winter census', 'Seven hundred and twelve buried. Seven hundred and twelve new sentries.'],
      ['eyes', 'Ren', 'I held the page to the light. Under the ink, the names had been crossed out.'],
    ],
    outro: [
      ['letter', 'Ren', 'There was a second list. Tomorrow’s date. My name at the top.'],
      ['guard', 'Captain of the Relay', 'Find the Jester. Ask what he does at dawn.'],
    ],
  }, {
    sky: 'eclipse',
    intro: [
      ['flight', 'Candle Jester', 'Every winter we light a candle for the lost. Guess who gets to blow them out.'],
      ['guard', 'Ren', 'He had seven hundred wicks burning in his chest.'],
    ],
    outro: [
      ['answer', 'Candle Jester', 'The king asked for a watch that never slept. So the clockmaker wound us into it.'],
      ['guard', 'Candle Jester', 'Your sister made the key.'],
    ],
  }, {
    sky: 'eclipse',
    intro: [
      ['letter', 'Ren', 'I broke the wax. My hands shook so badly I nearly dropped the whole city.'],
      ['letter', 'Ira', 'When the bell strikes, the Relay will turn everyone left alive into guards.'],
    ],
    outro: [
      ['letter', 'Ira', 'Read our names into the Spire and we go free. All but the voice that reads them.'],
      ['eyes', 'Ren', 'The last line was in my handwriting. I’d signed it when I was nine.'],
    ],
  }, {
    sky: 'night',
    intro: [
      ['flight', 'Ren  /  Seven winters ago', 'If you ever get lost, I promise to take your place.'],
      ['eyes', 'Ira', 'I kept that scrap of paper, Ren. You wrote your R backwards.'],
    ],
    outro: [
      ['crossing', 'Ira', 'A promise made at nine doesn’t bind you. There’s another way.'],
      ['eyes', 'Ira', 'Find the Captain below the city. He kept my first letter.'],
    ],
  }, {
    sky: 'eclipse',
    intro: [
      ['guard', 'Captain of the Relay', 'I sealed the gates to keep the order inside. I thought we had one more winter.'],
      ['letter', 'Ren', 'His copy was blank. Then I saw the pinholes. Two close together. One below.'],
    ],
    outro: [
      ['eyes', 'Ren', 'Two knocks. One answer. A message that needed no voice.'],
    ],
  }, {
    sky: 'eclipse',
    intro: [
      ['guard', 'Captain of the Relay', 'I can open the gate for three breaths. After that, the brass will have me again.'],
      ['answer', 'Captain of the Relay', 'When I come for you, don’t hesitate.'],
    ],
    outro: [
      ['answer', 'Captain of the Relay', 'Her number was never on a grave, Ren. It was on the first guard I built.'],
      ['flight', 'Ren', 'Behind me, all along the road, the lanterns went out in pairs.'],
    ],
  }, {
    sky: 'dawn',
    intro: [
      ['flight', 'Dawn Relay Spire', 'The clock takes its first breath.'],
      ['guard', 'Relay Sovereign', 'State the name of the voice to be left behind.'],
      ['eyes', 'Ren', 'I curled my hand into a fist.'],
    ],
    outro: [
      ['oath', 'Ren', 'I knocked twice.'],
      ['chorus', 'The seven hundred and twelve', 'Every door in the city knocked back.'],
      ['letter', 'Ira', 'There’s one letter left. Mine. I’d like you to decide where it goes.'],
    ],
  },
]

export const endings: Record<Choice, Beat[]> = {
  deliver: [
    ['home', 'Ren', 'I put her letter through the slot marked HOME.'],
    ['eyes', 'Ira', 'You can stop running now.'],
    ['dawn', 'Ren', 'In spring, the first thing to grow beside her stone was ivy. I gave it a head start.'],
  ],
  keep: [
    ['heart', 'Ren', 'I tucked her letter behind my heart.'],
    ['eyes', 'Ira', 'You’ll wear a hole through it, carrying me all that way.'],
    ['carry', 'Ren', 'Most days, the road is quiet. Some nights I knock twice on the buckle of my bag.'],
    ['buckle', 'Ira', 'Once, very softly, I answer.'],
  ],
}

// The voice masters and their measured lengths follow this exact edit order.
export const script = [...pages.flatMap(p=>[...p.intro,...p.outro]),...endings.deliver,...endings.keep]
export const beatLength = (line: string) => Math.max(3.2, 1.25 + line.length / 18)
export const chapterNumber = (index: number) => String(index + 1).padStart(2, '0')
