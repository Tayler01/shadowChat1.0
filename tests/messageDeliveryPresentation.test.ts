jest.mock('../src/lib/supabase', () => ({
  getWorkingClient: jest.fn(),
}))

import {
  isServerConfirmedMessage,
  selectLatestSentDirectMessageId,
  selectLatestSentGroupMessageId,
  selectLatestSentMessageId,
} from '../src/lib/messageDeliveryPresentation'

type DeliveryStatus = 'sending' | 'sent' | 'failed'

interface GroupRow {
  id: string
  user_id: string
  created_at: string
  optimistic?: boolean
  delivery_status?: DeliveryStatus
  pinned?: boolean
  message_type?: string
}

interface DirectRow {
  id: string
  sender_id: string
  conversation_id: string
  created_at: string
  optimistic?: boolean
  delivery_status?: DeliveryStatus
}

const at = (second: number) => `2026-11-20T10:00:${String(second).padStart(2, '0')}.000Z`

const group = (id: string, second: number, extra: Partial<GroupRow> = {}): GroupRow => ({
  id,
  user_id: 'me',
  created_at: at(second),
  pinned: false,
  message_type: 'text',
  ...extra,
})

const direct = (id: string, second: number, extra: Partial<DirectRow> = {}): DirectRow => ({
  id,
  sender_id: 'me',
  conversation_id: 'c1',
  created_at: at(second),
  ...extra,
})

const pending = { optimistic: true, delivery_status: 'sending' as const }
const failed = { optimistic: true, delivery_status: 'failed' as const }
const confirmed = { optimistic: false, delivery_status: 'sent' as const }

const latestGroup = (rows: GroupRow[], hasNewer = false, currentUserId: string | null = 'me') =>
  selectLatestSentGroupMessageId(rows, { currentUserId, hasNewer })

describe('isServerConfirmedMessage', () => {
  test('accepts fetched rows without a delivery status and acknowledged rows', () => {
    expect(isServerConfirmedMessage(group('a', 1))).toBe(true)
    expect(isServerConfirmedMessage(group('a', 1, confirmed))).toBe(true)
  })

  test('rejects pending, failed and any optimistic row even when it claims sent', () => {
    expect(isServerConfirmedMessage(group('a', 1, pending))).toBe(false)
    expect(isServerConfirmedMessage(group('a', 1, failed))).toBe(false)
    expect(isServerConfirmedMessage(group('a', 1, { optimistic: true, delivery_status: 'sent' }))).toBe(false)
    expect(isServerConfirmedMessage(group('a', 1, { delivery_status: 'sending' }))).toBe(false)
    expect(isServerConfirmedMessage(group('a', 1, { delivery_status: 'failed' }))).toBe(false)
  })
})

describe('latest Sent selection', () => {
  test('labels the newest confirmed own message, including fetched rows without a status', () => {
    expect(latestGroup([group('old', 1), group('newest', 3), group('theirs', 4, { user_id: 'them' })])).toBe('newest')
  })

  test('a pending newer message leaves the receipt on the previous confirmed one', () => {
    const rows = [group('first', 1), group('local-2', 2, pending)]
    expect(latestGroup(rows)).toBe('first')
  })

  test('confirmation moves the receipt to the newly acknowledged message', () => {
    const before = [group('first', 1), group('local-2', 2, pending)]
    const after = [group('first', 1), group('server-2', 2, confirmed)]
    expect(latestGroup(before)).toBe('first')
    expect(latestGroup(after)).toBe('server-2')
  })

  test('an optimistic row that already says sent never takes the receipt', () => {
    expect(latestGroup([group('first', 1), group('local-2', 2, { optimistic: true, delivery_status: 'sent' })])).toBe('first')
  })

  test('failed and retrying messages keep the receipt on the last confirmed one until the retry is acknowledged', () => {
    expect(latestGroup([group('first', 1), group('local-2', 2, failed)])).toBe('first')
    expect(latestGroup([group('first', 1), group('local-2', 2, pending)])).toBe('first')
    expect(latestGroup([group('first', 1), group('server-2', 2, confirmed)])).toBe('server-2')
  })

  test('uses canonical created_at then id order, not array or acknowledgement order', () => {
    // The later message is acknowledged first and the earlier one arrives last.
    const ackOrder = [group('b-later', 5, confirmed), group('a-earlier', 3, confirmed)]
    expect(latestGroup(ackOrder)).toBe('b-later')

    const tied = [group('m-2', 4), group('m-9', 4), group('m-5', 4)]
    expect(latestGroup(tied)).toBe('m-9')
    expect(latestGroup([...tied].reverse())).toBe('m-9')
  })

  test('other members, incoming realtime rows and a missing profile never produce a receipt', () => {
    const rows = [group('theirs', 1, { user_id: 'them', ...confirmed }), group('also-theirs', 2, { user_id: 'them' })]
    expect(latestGroup(rows)).toBeNull()
    expect(latestGroup([group('mine', 1)], false, null)).toBeNull()
  })

  test('the receipt follows the signed-in account', () => {
    const rows = [group('mine', 1), group('other-account', 2, { user_id: 'second' })]
    expect(latestGroup(rows, false, 'me')).toBe('mine')
    expect(latestGroup(rows, false, 'second')).toBe('other-account')
  })

  test('suppresses the receipt while the loaded window stops short of the newest messages', () => {
    expect(latestGroup([group('historical', 1), group('also-historical', 2)], true)).toBeNull()
  })

  test('generic selector honours a custom author and eligibility', () => {
    const rows = [group('mine', 1), group('skip', 2)]
    expect(selectLatestSentMessageId(rows, {
      currentUserId: 'me',
      getAuthorId: row => row.user_id,
      isEligible: row => row.id !== 'skip',
    })).toBe('mine')
  })
})

describe('group feed candidates', () => {
  test('hype event rows are not labelled', () => {
    expect(latestGroup([group('message', 1), group('hype-event', 2, { message_type: 'hype' })])).toBe('message')
  })

  test('a pinned row fetched from before the loaded window is not treated as the latest', () => {
    const rows = [
      group('old-pinned', 1, { pinned: true }),
      group('window-start', 10, { user_id: 'them' }),
      group('window-end', 11, { user_id: 'them' }),
    ]
    expect(latestGroup(rows)).toBeNull()
  })

  test('a pinned own message inside the loaded window is still eligible', () => {
    const rows = [
      group('window-start', 10, { user_id: 'them' }),
      group('pinned-mine', 11, { pinned: true }),
      group('window-end', 12, { user_id: 'them' }),
    ]
    expect(latestGroup(rows)).toBe('pinned-mine')
  })

  test('pinned rows alone cannot place the receipt', () => {
    expect(latestGroup([group('only-pinned', 1, { pinned: true })])).toBeNull()
  })
})

describe('fully loaded group history', () => {
  const latestLoadedGroup = (rows: GroupRow[], extra: { hasOlder?: boolean; hasNewer?: boolean } = {}) =>
    selectLatestSentGroupMessageId(rows, { currentUserId: 'me', hasOlder: false, ...extra })

  test('a group holding only pinned messages labels the latest confirmed own one', () => {
    const rows = [
      group('pinned-old', 1, { pinned: true }),
      group('pinned-latest', 3, { pinned: true }),
      group('pinned-theirs', 4, { pinned: true, user_id: 'them' }),
    ]
    expect(latestLoadedGroup(rows)).toBe('pinned-latest')
  })

  test('pinning the last unpinned message keeps its receipt', () => {
    const before = [group('older-pinned', 1, { pinned: true }), group('latest', 2)]
    const after = [group('older-pinned', 1, { pinned: true }), group('latest', 2, { pinned: true })]
    expect(latestLoadedGroup(before)).toBe('latest')
    expect(latestLoadedGroup(after)).toBe('latest')
  })

  test('a pending or failed newer message leaves the receipt on the pinned one', () => {
    expect(latestLoadedGroup([group('pinned-mine', 1, { pinned: true }), group('local-2', 2, pending)])).toBe('pinned-mine')
    expect(latestLoadedGroup([group('pinned-mine', 1, { pinned: true }), group('local-2', 2, failed)])).toBe('pinned-mine')
  })

  test('an older pinned row still loses to a newer confirmed own message', () => {
    const rows = [group('pinned-mine', 1, { pinned: true }), group('window-start', 10, { user_id: 'them' }), group('latest', 11)]
    expect(latestLoadedGroup(rows)).toBe('latest')
  })

  test('unknown or remaining older history keeps a historical pinned row quiet', () => {
    const pinnedOnly = [group('only-pinned', 1, { pinned: true })]
    const beforeWindow = [group('old-pinned', 1, { pinned: true }), group('window-start', 10, { user_id: 'them' })]
    expect(latestGroup(pinnedOnly)).toBeNull()
    expect(latestLoadedGroup(pinnedOnly, { hasOlder: true })).toBeNull()
    expect(latestLoadedGroup(beforeWindow, { hasOlder: true })).toBeNull()
  })

  test('newer messages that are not loaded still suppress the receipt', () => {
    expect(latestLoadedGroup([group('only-pinned', 1, { pinned: true })], { hasNewer: true })).toBeNull()
  })
})

describe('direct message scope', () => {
  const options = (extra: Partial<Parameters<typeof selectLatestSentDirectMessageId>[1]> = {}) => ({
    currentUserId: 'me',
    conversationId: 'c1',
    loadedConversationId: 'c1',
    ...extra,
  })

  test('labels the newest confirmed message sent by the signed-in member', () => {
    const rows = [direct('mine', 1), direct('reply', 2, { sender_id: 'them' }), direct('local', 3, pending)]
    expect(selectLatestSentDirectMessageId(rows, options())).toBe('mine')
  })

  test('confirmation moves the receipt and failures do not take it', () => {
    expect(selectLatestSentDirectMessageId([direct('mine', 1), direct('server', 3, confirmed)], options())).toBe('server')
    expect(selectLatestSentDirectMessageId([direct('mine', 1), direct('local', 3, failed)], options())).toBe('mine')
  })

  test('shows nothing while another conversation is still loaded', () => {
    const rows = [direct('stale', 1)]
    expect(selectLatestSentDirectMessageId(rows, options({ loadedConversationId: 'c0' }))).toBeNull()
    expect(selectLatestSentDirectMessageId(rows, options({ conversationId: null }))).toBeNull()
  })

  test('ignores rows from another conversation', () => {
    const rows = [direct('here', 1), direct('elsewhere', 5, { conversation_id: 'c2' })]
    expect(selectLatestSentDirectMessageId(rows, options())).toBe('here')
  })

  test('suppresses the receipt when newer messages are not loaded', () => {
    expect(selectLatestSentDirectMessageId([direct('historical', 1)], options({ hasNewer: true }))).toBeNull()
  })
})
