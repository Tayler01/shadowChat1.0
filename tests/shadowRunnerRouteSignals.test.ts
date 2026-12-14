import { RunnerIntent, trainingStep } from '../src/features/games/shadow-runner/game/routeSignals'

describe('courier input windows in active scene time', () => {
  const queue = new RunnerIntent()
  beforeEach(() => queue.clear())

  test('a short step off a lip preserves one full jump, then only the air jump', () => {
    queue.step(0, true, true, false, 0, false, false)
    expect(queue.step(95, false, true, false, 0, true, false)).toMatchObject({ leap: true, groundJump: true })
    expect(queue.step(96, false, true, false, 0, true, false)).toMatchObject({ leap: true, groundJump: false })
    expect(queue.step(97, false, false, false, 0, true, false).leap).toBe(false)
  })

  test('a landing and a recovered strike consume short taps exactly once', () => {
    expect(queue.step(400, false, false, false, 490, true, true)).toMatchObject({ leap: false, strike: false })
    expect(queue.step(490, true, true, false, 490, false, false)).toMatchObject({ leap: true, strike: true })
    expect(queue.step(500, false, true, false, 490, false, false)).toMatchObject({ leap: false, strike: false })
  })

  test('a roof blocks jumping, old presses expire and interruption discards both edges', () => {
    expect(queue.step(350, true, true, true, 400, true, true).leap).toBe(false)
    expect(queue.step(470, true, true, false, 400, false, false)).toMatchObject({ leap: false, strike: false })
    queue.step(480, false, false, false, 550, true, true)
    queue.clear()
    expect(queue.step(550, true, true, false, 550, false, false)).toMatchObject({ leap: false, strike: false })
  })
})

test('training follows actual height obstacles, the crawl and required sentry', () => {
  expect([112, 404, 680, 880, 1400, 2110, 2540].map(x => trainingStep(x, false, false)))
    .toEqual(['move', 'jump', 'double', 'drop', 'duck', 'strike', 'back'])
  expect(trainingStep(1580, false, true)).toBe('crawl')
  expect(trainingStep(1890, false, true)).toBe('stand')
  expect(trainingStep(2450, true, false)).toBe('gate')
})
