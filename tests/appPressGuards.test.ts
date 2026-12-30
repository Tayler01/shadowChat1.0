import { installAppPressGuards } from '../src/lib/appPressGuards'

let removeGuards: () => void

beforeEach(() => {
  removeGuards = installAppPressGuards()
})

afterEach(() => {
  removeGuards()
  document.body.replaceChildren()
})

function fixture(html: string) {
  const container = document.createElement('div')
  container.innerHTML = html
  document.body.appendChild(container)
  return container
}

function allowed(target: EventTarget, type: string, pointerType?: string) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  if (pointerType) Object.assign(event, { pointerType })
  return target.dispatchEvent(event)
}

it('suppresses native menus and selection without cancelling app actions', () => {
  const menu = fixture('<button><span>Copy</span></button>')
  const label = menu.querySelector('span')!
  const handle = jest.fn()
  menu.addEventListener('contextmenu', handle)
  expect(allowed(label, 'contextmenu', 'touch')).toBe(false)
  expect(handle).toHaveBeenCalledTimes(1)
  expect(allowed(label.firstChild!, 'selectstart')).toBe(false)
  expect(allowed(label, 'pointerdown', 'touch')).toBe(true)
  expect(allowed(label, 'click')).toBe(true)
  expect(allowed(label, 'copy')).toBe(true)
  removeGuards()
  expect(allowed(label, 'contextmenu')).toBe(true)
})

it('protects medal artwork without stealing the intentional drag of an editable control', () => {
  const row = fixture('<img draggable="false" src="/medals/achievements/checkers-crown-inline.webp"><input>')
  const medal = row.querySelector('img')!
  expect(allowed(medal, 'dragstart')).toBe(false)
  expect(allowed(medal, 'contextmenu', 'touch')).toBe(false)
  expect(allowed(row.querySelector('input')!, 'dragstart')).toBe(true)
})

it('retains editing, paste, native media controls and explicitly selectable text', () => {
  const root = fixture(`
    <textarea></textarea><input><select></select><video controls></video><audio controls></audio>
    <div contenteditable="true"><span>Draft</span></div>
    <div contenteditable="plaintext-only">Caption</div>
    <p style="user-select:text">Reading surface</p>
  `)
  for (const node of root.querySelectorAll('*')) {
    for (const type of ['selectstart', 'contextmenu', 'cut', 'copy', 'paste']) {
      expect(allowed(node, type, 'touch')).toBe(true)
    }
  }
})

it('retains deliberate link activation and desktop link options', () => {
  const target = fixture('<a href="#target"><span>Link</span></a>').querySelector('span')!
  expect(allowed(target, 'contextmenu', 'touch')).toBe(false)
  expect(allowed(target, 'contextmenu', 'mouse')).toBe(true)
  expect(allowed(target, 'click', 'touch')).toBe(true)
})
