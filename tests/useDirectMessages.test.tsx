import { useConversationMessages as useStreamlinedConversationMessages } from '../apps/streamlined/src-overrides/hooks/useDirectMessages';
jest.mock('../apps/streamlined/src-overrides/hooks/useAuth', () => jest.requireMock('../src/hooks/useAuth'));
jest.mock('../apps/streamlined/src-overrides/lib/supabase', () => jest.requireMock('../src/lib/supabase'));
jest.mock('../apps/streamlined/src-overrides/lib/localMessageOutbox', () => jest.requireActual('../src/lib/localMessageOutbox'));
import { StrictMode, useLayoutEffect, type ReactNode } from 'react';
import { renderHook, act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useDirectMessages, DirectMessagesProvider } from '../src/hooks/useDirectMessages';
import { useAuth } from '../src/hooks/useAuth';
import * as dmModule from '../src/hooks/useDirectMessages';
import * as searchModule from '../src/hooks/useUserSearch';
import * as allUsersModule from '../src/hooks/useAllUsers';
import {
  fetchDMConversations,
  getOrCreateDMConversation,
  getRealtimeClient,
  getWorkingClient,
  ensureSession,
  markDMMessagesRead,
  markDMMessagesReadThrough,
  refreshSessionLocked,
  supabase,
} from '../src/lib/supabase';
import { runRealtimeRecovery } from '../src/lib/realtimeRecovery';
import { DirectMessagesView } from '../src/components/dms/DirectMessagesView';
import { triggerDMPushNotification } from '../src/lib/push';
import { getDMMessageWindow, getDMReadWindow } from '../src/lib/dmConversationRetrieval';

const mockPlayMessage = jest.fn();

const mockPrepareMessageMedia = jest.fn();
jest.mock('../src/lib/privateMediaUrls', () => ({ PRIVATE_MEDIA_ENABLED: false }));
jest.mock('../src/lib/privateMediaCopies', () => ({ prepareMessageMedia: (...args: unknown[]) => mockPrepareMessageMedia(...args) }));
jest.mock('../src/hooks/useAuth');
jest.mock('../src/hooks/useRealtimeRecovery', () => ({
  useRealtimeRecovery: jest.fn(),
}));
jest.mock('../src/hooks/useSoundEffects', () => ({
  useSoundEffects: () => ({ playMessage: mockPlayMessage }),
}));
jest.mock('../src/hooks/useTyping', () => ({
  useTyping: () => ({ typingUsers: [], startTyping: jest.fn(), stopTyping: jest.fn() }),
}));
const mockCursorState = jest.fn()
jest.mock('../src/hooks/useReadCursor', () => ({
  useReadCursor: () => mockCursorState() ?? ({ cursor: null, loading: false, markRead: jest.fn() }),
}));
jest.mock('../src/hooks/useBoardBadges', () => ({
  useBoardBadges: () => ({
    count: 0,
    navCount: 0,
    countsByBoard: {},
    refresh: jest.fn(),
    markFeedSeen: jest.fn(),
  }),
}));
jest.mock('../src/hooks/useIsDesktop', () => ({
  useIsDesktop: jest.fn(() => true),
}));
jest.mock('../src/lib/push', () => ({
  triggerDMPushNotification: jest.fn().mockResolvedValue(undefined),
  triggerReactionPushNotification: jest.fn().mockResolvedValue(undefined),
  fetchConversationNotificationMute: jest.fn().mockResolvedValue(false),
  setConversationNotificationMute: jest.fn().mockResolvedValue(true),
}));
jest.mock('../src/lib/realtimeRecovery', () => ({
  runRealtimeRecovery: jest.fn().mockResolvedValue({ ok: true, skipped: false, reason: 'channel-error' }),
}));
jest.mock('../src/lib/dmConversationRetrieval', () => ({
  getDMMessageWindow: jest.fn(),
  getDMReadWindow: jest.fn(),
}));
jest.mock('../src/config', () => ({
  MESSAGE_FETCH_LIMIT: 40,
}));
jest.mock('../src/lib/supabase', () => {
  return {
    supabase: {
      from: jest.fn(),
      channel: jest.fn(),
      removeChannel: jest.fn(),
      auth: { getSession: jest.fn(), refreshSession: jest.fn() },
    },
    getWorkingClient: jest.fn(),
    getRealtimeClient: jest.fn(),
    fetchDMConversations: jest.fn().mockResolvedValue([]),
    getOrCreateDMConversation: jest.fn(),
    markDMMessagesRead: jest.fn(),
    markDMMessagesReadThrough: jest.fn(),
    ensureSession: jest.fn().mockResolvedValue(true),
    refreshSessionLocked: jest.fn(),
    withTimeout: jest.fn((promise: Promise<unknown>) => promise),
  };
});

type SupabaseMock = jest.Mocked<typeof supabase>;
type WorkingClient = {
  from: jest.Mock;
  channel: jest.Mock;
  removeChannel: jest.Mock;
  auth: {
    getSession: jest.Mock;
    refreshSession: jest.Mock;
  };
};

const createQuery = (overrides: Record<string, unknown> = {}) => {
  const query: Record<string, any> = {
    select: jest.fn(() => query),
    single: jest.fn().mockResolvedValue({ data: [], error: null }),
    maybeSingle: jest.fn().mockResolvedValue({ data: null, error: null }),
    order: jest.fn(() => query),
    limit: jest.fn(() => query),
    update: jest.fn(() => query),
    delete: jest.fn(() => query),
    eq: jest.fn(() => query),
    neq: jest.fn(() => query),
    is: jest.fn(() => query),
    insert: jest.fn(() => query),
    contains: jest.fn(() => query),
    or: jest.fn(() => query),
    lt: jest.fn(() => query),
  };

  Object.assign(query, overrides);
  return query;
};

const createDeferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });

  return { promise, resolve, reject };
};

let workingClient: WorkingClient;

beforeEach(() => {
  (jest.requireMock("../src/lib/privateMediaUrls") as { PRIVATE_MEDIA_ENABLED: boolean }).PRIVATE_MEDIA_ENABLED = false;
  jest.resetAllMocks();
  window.localStorage.clear();
  (useAuth as jest.Mock).mockReturnValue({ user: { id: 'u1' } });

  workingClient = {
    from: jest.fn(() => createQuery()),
    channel: jest.fn(() => ({
      on: jest.fn().mockReturnThis(),
      subscribe: jest.fn(),
      send: jest.fn(),
      state: 'joined',
    })),
    removeChannel: jest.fn(),
    auth: {
      getSession: jest.fn(),
      refreshSession: jest.fn(),
    },
  };

  (getWorkingClient as jest.Mock).mockResolvedValue(workingClient);
  (getRealtimeClient as jest.Mock).mockReturnValue(workingClient);
  (fetchDMConversations as jest.Mock).mockResolvedValue([]);
  (markDMMessagesRead as jest.Mock).mockResolvedValue(undefined);
  (markDMMessagesReadThrough as jest.Mock).mockResolvedValue(0);
  (ensureSession as jest.Mock).mockResolvedValue(true);
  (refreshSessionLocked as jest.Mock).mockResolvedValue({ data: { session: {} }, error: null });
  (runRealtimeRecovery as jest.Mock).mockResolvedValue({ ok: true, skipped: false, reason: 'channel-error' });
  (triggerDMPushNotification as jest.Mock).mockResolvedValue(undefined);
  (getDMMessageWindow as jest.Mock).mockResolvedValue({
    messages: [],
    hasOlder: false,
    hasNewer: false,
    targetStatus: 'missing',
  });

  const sb = supabase as SupabaseMock;
  sb.from.mockImplementation(() => createQuery() as any);
  sb.channel.mockReturnValue({ on: jest.fn().mockReturnThis(), subscribe: jest.fn(), send: jest.fn(), state: 'joined' } as any);
  sb.removeChannel.mockResolvedValue();
});

test('sendMessage retries on 401 error', async () => {
  const insertFail = jest.fn(() => ({
    select: () => ({
      single: () => Promise.resolve({ data: null, error: { status: 401, message: 'unauth' } }),
    }),
  }));
  const insertSuccess = jest.fn(() => ({
    select: () => ({
      single: () => Promise.resolve({ data: { id: '1' }, error: null }),
    }),
  }));

  const { result } = renderHook(() => useDirectMessages(), { wrapper: DirectMessagesProvider });

  await waitFor(() => expect(result.current.loading).toBe(false));

  await act(async () => {
    result.current.setCurrentConversation('conv1');
  });

  workingClient.from.mockClear();
  workingClient.from
    .mockReturnValueOnce(createQuery({ insert: insertFail }) as any)
    .mockReturnValueOnce(createQuery({ insert: insertSuccess }) as any);
  (ensureSession as jest.Mock)
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(true);

  await act(async () => {
    await result.current.sendMessage('hello');
  });

  expect(insertFail).toHaveBeenCalled();
  expect(ensureSession).toHaveBeenNthCalledWith(1);
  expect(ensureSession).toHaveBeenNthCalledWith(2, true);
  expect(insertSuccess).toHaveBeenCalled();
});

test('sends audio message with proper type', async () => {
  const insertFn = jest.fn(() => ({
    select: () => ({ single: () => Promise.resolve({ data: { id: '1' }, error: null }) })
  }));

  const { result } = renderHook(() => useDirectMessages(), { wrapper: DirectMessagesProvider });

  await waitFor(() => expect(result.current.loading).toBe(false));

  await act(async () => {
    result.current.setCurrentConversation('conv1');
  });

  workingClient.from.mockClear();
  workingClient.from.mockImplementationOnce(() => createQuery({ insert: insertFn }) as any);

  await act(async () => {
    await result.current.sendMessage('https://example.com/a.webm', 'audio');
  });

  expect(insertFn).toHaveBeenCalledWith({
    conversation_id: 'conv1',
    sender_id: 'u1',
    client_message_id: expect.any(String),
    content: '',
    message_type: 'audio',
    audio_url: 'https://example.com/a.webm',
  });
});

test('startConversation sets currentConversation', async () => {
  const maybeSingle = jest.fn().mockResolvedValue({ data: { id: 'u2' }, error: null });
  workingClient.from.mockImplementationOnce(() => createQuery({ maybeSingle }) as any);

  (getOrCreateDMConversation as jest.Mock).mockResolvedValue('c1');
  (fetchDMConversations as jest.Mock).mockResolvedValue([{ id: 'c1' }]);

  const { result } = renderHook(() => useDirectMessages(), { wrapper: DirectMessagesProvider });

  await waitFor(() => expect(result.current.loading).toBe(false));

  await act(async () => {
    const id = await result.current.startConversation('bob');
    expect(id).toBe('c1');
  });

  expect(result.current.currentConversation).toBe('c1');
  expect(maybeSingle).toHaveBeenCalled();
});

test('startConversation throws when user not found', async () => {
  workingClient.from.mockImplementationOnce(() => createQuery({
    maybeSingle: jest.fn().mockResolvedValue({ data: null, error: null }),
  }) as any);

  const { result } = renderHook(() => useDirectMessages(), { wrapper: DirectMessagesProvider });

  await waitFor(() => expect(result.current.loading).toBe(false));

  await expect(result.current.startConversation('missing')).rejects.toThrow('User not found');
});

test('keeps existing conversations when a resume refresh fails', async () => {
  const conversation = {
    id: 'c1',
    other_user: {
      id: 'u2',
      username: 'bob',
      display_name: 'Bob',
      avatar_url: '',
      color: 'red',
      status: 'online',
    },
    last_message: null,
    unread_count: 0,
  };
  const realtimeRecoveryMock = jest.requireMock('../src/hooks/useRealtimeRecovery') as {
    useRealtimeRecovery: jest.Mock
  };

  (fetchDMConversations as jest.Mock)
    .mockResolvedValueOnce([conversation])
    .mockRejectedValueOnce(new Error('network offline after resume'));

  const { result } = renderHook(() => useDirectMessages(), { wrapper: DirectMessagesProvider });

  await waitFor(() => expect(result.current.conversations).toEqual([conversation]));
  const initialChannelCalls = workingClient.channel.mock.calls.length;

  const recoveryHandler = realtimeRecoveryMock.useRealtimeRecovery.mock.calls[0]?.[0] as (() => void) | undefined;
  expect(recoveryHandler).toBeDefined();

  act(() => {
    recoveryHandler?.();
  });

  await waitFor(() => expect(fetchDMConversations).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(workingClient.channel.mock.calls.length).toBeGreaterThan(initialChannelCalls));
  const topics = workingClient.channel.mock.calls.map(([topic]) => topic as string);
  expect(topics.every(topic => /^dm_messages:u1:/.test(topic))).toBe(true);
  expect(new Set(topics).size).toBe(topics.length);
  expect(result.current.conversations).toEqual([conversation]);
});

test('uses one DM realtime channel and hydrates an active-thread insert once', async () => {
  const conversation = {
    id: 'conv1',
    other_user: {
      id: 'u2',
      username: 'bob',
      display_name: 'Bob',
      avatar_url: '',
      color: 'red',
      status: 'online',
    },
    last_message: null,
    unread_count: 0,
  };
  const incoming = {
    id: 'message-live-1',
    conversation_id: 'conv1',
    sender_id: 'u2',
    content: 'live hello',
    message_type: 'text',
    created_at: '2026-04-21T12:30:00.000Z',
    updated_at: '2026-04-21T12:30:00.000Z',
    reactions: {},
  };
  const hydrated = {
    ...incoming,
    sender: conversation.other_user,
  };
  const handlers = new Map<string, (payload: { new?: typeof incoming; old?: Partial<typeof incoming> }) => void>();
  const channel = {
    on: jest.fn(function (
      _kind: string,
      config: { event: string },
      handler: (payload: { new?: typeof incoming; old?: Partial<typeof incoming> }) => void
    ) {
      handlers.set(config.event, handler);
      return this;
    }),
    subscribe: jest.fn().mockReturnThis(),
    send: jest.fn(),
    state: 'joined',
  };
  const hydrateQuery = createQuery({
    limit: jest.fn().mockResolvedValue({ data: [], error: null }),
    maybeSingle: jest.fn().mockResolvedValue({ data: hydrated, error: null }),
  });

  (fetchDMConversations as jest.Mock).mockResolvedValue([conversation]);
  workingClient.channel.mockReturnValue(channel as any);
  workingClient.from.mockImplementation(() => hydrateQuery as any);

  const { result } = renderHook(() => useDirectMessages(), { wrapper: DirectMessagesProvider });

  await waitFor(() => expect(result.current.conversations).toEqual([conversation]));
  await waitFor(() => expect(workingClient.channel).toHaveBeenCalledTimes(1));
  act(() => {
    result.current.setCurrentConversation('conv1');
  });
  await waitFor(() => expect(result.current.messagesLoading).toBe(false));

  expect(workingClient.channel).toHaveBeenCalledTimes(1);
  expect(handlers.get('INSERT')).toBeDefined();
  act(() => {
    handlers.get('INSERT')?.({ new: incoming });
  });

  await waitFor(() => expect(result.current.messages).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: incoming.id, sender: conversation.other_user }),
  ])));
  expect(hydrateQuery.maybeSingle).toHaveBeenCalledTimes(1);
  expect(mockPlayMessage).toHaveBeenCalledTimes(1);
  expect(workingClient.channel).toHaveBeenCalledTimes(1);

  expect(handlers.get('DELETE')).toBeDefined();
  act(() => {
    handlers.get('DELETE')?.({ old: { id: incoming.id, conversation_id: incoming.conversation_id } });
  });
  await waitFor(() => expect(result.current.messages).not.toEqual(expect.arrayContaining([
    expect.objectContaining({ id: incoming.id }),
  ])));
  await waitFor(() => expect(fetchDMConversations).toHaveBeenCalledTimes(2));
});

test.each(['u1', 'u2'])('preserves a manually owned DM window for an unseen realtime message from %s until explicit latest', async (senderId) => {
  const conversation = { id: 'conv1', other_user: { id: 'u2', username: 'bob' }, unread_count: 0, last_message: null };
  const retained = Array.from({ length: 200 }, (_, index) => ({
    id: `old-${index}`, conversation_id: 'conv1', sender_id: 'u2', content: `retained ${index}`,
    message_type: 'text', created_at: new Date(Date.UTC(2026, 3, 21, 12, 0, index)).toISOString(),
    reactions: {}, sender: conversation.other_user,
  }));
  const incoming = { ...retained[199], id: 'new-during-gesture', sender_id: senderId, created_at: '2026-04-21T12:30:00.000Z' };
  let latest = retained;
  const handlers = new Map<string, (payload: { new: typeof incoming }) => void>();
  const channel = {
    on: jest.fn(function (_kind: string, config: {event: string}, handler: (payload: {new: typeof incoming}) => void) { handlers.set(config.event, handler); return this; }),
    subscribe: jest.fn().mockReturnThis(), send: jest.fn(), state: 'joined',
  };
  const query = createQuery({
    limit: jest.fn(() => Promise.resolve({data: [...latest].reverse(), error: null})),
    maybeSingle: jest.fn().mockResolvedValue({data: incoming, error: null}),
  });
  (fetchDMConversations as jest.Mock).mockResolvedValue([conversation]);
  workingClient.channel.mockReturnValue(channel as any);
  workingClient.from.mockReturnValue(query as any);
  const { result } = renderHook(() => useDirectMessages(), {wrapper: DirectMessagesProvider});
  await waitFor(() => expect(result.current.loading).toBe(false));
  act(() => result.current.setCurrentConversation('conv1'));
  await waitFor(() => expect(result.current.messages).toHaveLength(200));
  const retainedIds = result.current.messages.map(message => message.id);
  act(() => {
    result.current.setFollowingLatest(false);
    handlers.get('INSERT')?.({new: incoming});
  });
  await waitFor(() => expect(result.current.hasNewer).toBe(true));
  expect(result.current.messages.map(message => message.id)).toEqual(retainedIds);
  await act(async () => { await result.current.markAsRead('conv1'); });
  expect(markDMMessagesRead).not.toHaveBeenCalled();
  latest = [...retained, incoming];
  await act(async () => {
    result.current.setFollowingLatest(true);
    await result.current.loadLatestMessages();
  });
  expect(result.current.hasNewer).toBe(false);
  expect(result.current.messages.some(message => message.id === incoming.id)).toBe(true);
  expect(result.current.messages).toHaveLength(200);
});

const windowRaceStrictWrapper = ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode>;

const windowRaceSender = { id: 'u2', username: 'bob', display_name: 'Bob', status: 'online' as const, status_message: '', color: 'gold', last_active: '2026-04-21T12:00:00.000Z', created_at: '2026-04-21T12:00:00.000Z', updated_at: '2026-04-21T12:00:00.000Z' };

describe.each([['full', dmModule.useConversationMessages], ['streamlined', useStreamlinedConversationMessages]] as const)('%s deferred DM window reconciliation', (_edition, useEditionConversationMessages) => {
test.each(['conversation', 'account', 'close', 'sign-out'])('the first commit after a %s switch hides the previous window', async change => {
  const row = { id: 'private-a', conversation_id: 'conv1', sender_id: 'u2', content: 'Private A', message_type: 'text' as const, created_at: '2026-04-21T12:00:00.000Z', reactions: {}, sender: windowRaceSender };
  workingClient.from.mockReturnValue(createQuery({ limit: jest.fn().mockResolvedValue({ data: [row], error: null }) }) as any);
  const commits: { ids: string[]; loaded: string | null; loading: boolean }[] = [];
  const { result, rerender } = renderHook(({ switched }) => {
    const conversation = !switched ? 'conv1' : change === 'conversation' ? 'conv2' : change === 'close' ? null : 'conv1';
    const view = useEditionConversationMessages(conversation);
    // A post-effect assertion misses a transient commit under the wrong header.
    useLayoutEffect(() => {
      if (switched) commits.push({ ids: view.messages.map(message => message.id), loaded: view.conversationId, loading: view.loading });
    });
    return view;
  }, { initialProps: { switched: false }, wrapper: windowRaceStrictWrapper });
  await waitFor(() => expect(result.current.messages.map(message => message.id)).toEqual(['private-a']));
  if (change === 'account') (useAuth as jest.Mock).mockReturnValue({ user: { id: 'different-account' } });
  if (change === 'sign-out') (useAuth as jest.Mock).mockReturnValue({ user: null });
  const opensAnotherWindow = change === 'conversation' || change === 'account';
  const nextRow = { ...row, id: 'next-b', conversation_id: change === 'conversation' ? 'conv2' : 'conv1' };
  workingClient.from.mockReturnValue(createQuery({ limit: jest.fn().mockResolvedValue({ data: [nextRow], error: null }) }) as any);
  rerender({ switched: true });
  expect(commits[0]).toEqual({ ids: [], loaded: null, loading: opensAnotherWindow });
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.messages.map(message => message.id)).toEqual(opensAnotherWindow ? ['next-b'] : []);
  expect(commits.flatMap(commit => commit.ids)).not.toContain('private-a');
});

test.each([
  ['read', false], ['target', false], ['read', true], ['target', true],
] as const)('keeps post-request DM changes inside a delayed %s window (historical=%s)', async (kind, historical) => {
  const old = { id: 'old-row', conversation_id: 'conv1', sender_id: 'u2', content: 'old', message_type: 'text' as const, created_at: '2026-04-21T12:00:00.000Z', updated_at: '2026-04-21T12:00:00.000Z', reactions: {}, sender: windowRaceSender };
  const outside = { ...old, id: 'outside-requested-window', created_at: '2026-04-21T11:59:00.000Z' };
  const removed = { ...old, id: 'deleted-after-request', created_at: '2026-04-21T12:00:30.000Z' };
  const incoming = { ...old, id: 'arrived-after-window-request', content: 'live', created_at: '2026-04-21T12:01:00.000Z' };
  const query = createQuery({ limit: jest.fn().mockResolvedValue({ data: [removed, old, outside], error: null }), maybeSingle: jest.fn().mockResolvedValue({ data: incoming, error: null }) });
  workingClient.from.mockReturnValue(query as any);
  const deferred = createDeferred<any>();
  ((kind === 'read' ? getDMReadWindow : getDMMessageWindow) as jest.Mock).mockReturnValueOnce(deferred.promise);
  const { result } = renderHook(() => useEditionConversationMessages('conv1'), { wrapper: windowRaceStrictWrapper });
  await waitFor(() => expect(result.current.loading).toBe(false));
  let pending!: Promise<boolean>;
  act(() => { pending = kind === 'read' ? result.current.loadReadWindow() : result.current.loadMessageWindow(old.id); });
  await act(async () => { await result.current.handleRealtimeInsert(incoming); });
  expect(result.current.messages.some(message => message.id === incoming.id)).toBe(true);
  act(() => {
    result.current.handleRealtimeUpdate({ ...old, content: 'edited after request' });
    result.current.handleRealtimeUpdate({ ...outside, content: 'outside edit must stay outside' });
    result.current.handleRealtimeDelete(removed);
  });
  await act(async () => {
    deferred.resolve({ messages: [old, removed].map(message => ({ id: message.id, conversationId: 'conv1', senderId: 'u2', content: message.content, messageType: 'text', createdAt: message.created_at, updatedAt: message.updated_at, reactions: {}, sender: message.sender })), hasOlder: true, hasNewer: historical, targetStatus: 'resolved' });
    await pending;
  });
  expect(result.current.messages.map(message => message.id)).toEqual(historical ? [old.id] : [old.id, incoming.id]);
  expect(result.current.messages[0].content).toBe('edited after request');
  expect(result.current.hasNewer).toBe(historical);
});

test.each([false, true])('reconciles a deferred read-restoration arrival against the returned snapshot (included=%s)', async (included) => {
  const old = { id: 'old-row', conversation_id: 'conv1', sender_id: 'u2', content: 'old', message_type: 'text' as const, created_at: '2026-04-21T12:00:00.000Z', reactions: {}, sender: windowRaceSender };
  const incoming = { ...old, id: 'deferred-arrival', created_at: '2026-04-21T12:01:00.000Z' };
  let hydration = incoming;
  workingClient.from.mockReturnValue(createQuery({ limit: jest.fn().mockResolvedValue({ data: [old], error: null }), maybeSingle: jest.fn(() => Promise.resolve({ data: hydration, error: null })) }) as any);
  const deferred = createDeferred<any>();
  (getDMReadWindow as jest.Mock).mockReturnValueOnce(deferred.promise);
  const { result } = renderHook(() => useEditionConversationMessages('conv1'), { wrapper: windowRaceStrictWrapper });
  await waitFor(() => expect(result.current.loading).toBe(false));
  let pending!: Promise<boolean>;
  act(() => { result.current.setFollowingLatest(false); pending = result.current.loadReadWindow(); });
  await act(async () => { await result.current.handleRealtimeInsert(incoming); });
  expect(result.current.hasNewer).toBe(true);
  await act(async () => {
    deferred.resolve({ messages: (included ? [old, incoming] : [old]).map(message => ({ id: message.id, conversationId: 'conv1', senderId: 'u2', content: message.content, messageType: 'text', createdAt: message.created_at, updatedAt: message.created_at, reactions: {}, sender: message.sender })), hasOlder: false, hasNewer: false });
    await pending;
    if (included) {
      result.current.setFollowingLatest(true);
      hydration = { ...incoming, id: 'immediate-next-arrival', created_at: '2026-04-21T12:02:00.000Z' };
      await result.current.handleRealtimeInsert(hydration);
    }
  });
  expect(result.current.messages.map(message => message.id)).toEqual(included ? [old.id, incoming.id, 'immediate-next-arrival'] : [old.id]);
  expect(result.current.hasNewer).toBe(!included);
});

test.each([
  ['read', 'conversation'], ['target', 'conversation'], ['read', 'account'], ['target', 'account'],
] as const)('ignores a delayed %s window after the %s changes', async (kind, scope) => {
  workingClient.from.mockReturnValue(createQuery({ limit: jest.fn().mockResolvedValue({ data: [], error: null }) }) as any);
  const deferred = createDeferred<any>();
  ((kind === 'read' ? getDMReadWindow : getDMMessageWindow) as jest.Mock).mockReturnValueOnce(deferred.promise);
  const { result, rerender } = renderHook(({ conversation }) => useEditionConversationMessages(conversation), { initialProps: { conversation: 'conv1' }, wrapper: windowRaceStrictWrapper });
  await waitFor(() => expect(result.current.loading).toBe(false));
  let pending!: Promise<boolean>;
  act(() => { pending = kind === 'read' ? result.current.loadReadWindow() : result.current.loadMessageWindow('old-target'); });
  if (scope === 'account') (useAuth as jest.Mock).mockReturnValue({ user: { id: 'different-account' } });
  rerender({ conversation: scope === 'conversation' ? 'conv2' : 'conv1' });
  await waitFor(() => expect(result.current.loading).toBe(false));
  await act(async () => {
    deferred.resolve({ messages: [{ id: 'old-target', conversationId: 'conv1', senderId: 'u2', content: 'stale scope', messageType: 'text', createdAt: '2026-04-21T12:00:00.000Z', reactions: {} }], hasOlder: false, hasNewer: false, targetStatus: 'resolved' });
    await expect(pending).resolves.toBe(false);
  });
  expect(result.current.messages).toEqual([]);
});

test('keeps older-history availability when realtime reconciliation trims a restored window', async () => {
  const old = { id: 'old-row', conversation_id: 'conv1', sender_id: 'u2', content: 'old', message_type: 'text' as const, created_at: '2026-04-21T12:00:00.000Z', reactions: {}, sender: windowRaceSender };
  let hydration = old;
  workingClient.from.mockReturnValue(createQuery({ limit: jest.fn().mockResolvedValue({ data: [old], error: null }), maybeSingle: jest.fn(() => Promise.resolve({ data: hydration, error: null })) }) as any);
  const deferred = createDeferred<any>();
  (getDMReadWindow as jest.Mock).mockReturnValueOnce(deferred.promise);
  const { result } = renderHook(() => useEditionConversationMessages('conv1'), { wrapper: windowRaceStrictWrapper });
  await waitFor(() => expect(result.current.loading).toBe(false));
  let pending!: Promise<boolean>;
  act(() => { pending = result.current.loadReadWindow(); });
  for (let index = 1; index <= 201; index += 1) {
    hydration = { ...old, id: `arrival-${index}`, created_at: new Date(Date.UTC(2026, 3, 21, 12, 0, index)).toISOString() };
    await act(async () => { await result.current.handleRealtimeInsert(hydration); });
  }
  await act(async () => {
    deferred.resolve({ messages: [{ id: old.id, conversationId: 'conv1', senderId: 'u2', content: old.content, messageType: 'text', createdAt: old.created_at, updatedAt: old.created_at, reactions: {}, sender: old.sender }], hasOlder: false, hasNewer: false });
    await pending;
  });
  expect(result.current.messages).toHaveLength(200);
  expect(result.current.messages[result.current.messages.length - 1]?.id).toBe('arrival-201');
  expect(result.current.hasMore).toBe(true);
});

});

test('loads an authoritative historical message window without falling back when missing', async () => {
  const historicalMessage = {
    id: '00000000-0000-4000-8000-000000000031',
    conversationId: '00000000-0000-4000-8000-000000000021',
    senderId: 'u2',
    content: 'Older exact message',
    messageType: 'text',
    fileUrl: null,
    thumbnailUrl: null,
    thumbnailPath: 'dm/c1/thumb.webp',
    audioUrl: null,
    audioDuration: null,
    clientMessageId: 'client-history-1',
    replyTo: null,
    reactions: {},
    readAt: '2026-04-20T12:10:00.000Z',
    readBy: ['u1'],
    editedAt: null,
    mediaProcessedAt: '2026-04-20T12:05:00.000Z',
    createdAt: '2026-04-20T12:00:00.000Z',
    updatedAt: '2026-04-20T12:00:00.000Z',
    mediaWidth: null,
    mediaHeight: null,
    sender: { id: 'u2', username: 'bob', display_name: 'Bob' },
  };
  (getDMMessageWindow as jest.Mock)
    .mockResolvedValueOnce({
      messages: [historicalMessage],
      hasOlder: true,
      hasNewer: true,
      targetStatus: 'resolved',
    })
    .mockResolvedValueOnce({
      messages: [],
      hasOlder: false,
      hasNewer: false,
      targetStatus: 'missing',
    });

  const { result } = renderHook(() => useDirectMessages(), { wrapper: DirectMessagesProvider });
  await waitFor(() => expect(result.current.loading).toBe(false));
  act(() => result.current.setCurrentConversation(historicalMessage.conversationId));
  await waitFor(() => expect(result.current.messagesLoading).toBe(false));

  await act(async () => {
    await expect(result.current.loadMessageWindow(historicalMessage.id)).resolves.toBe(true);
  });
  expect(result.current.messages).toEqual(expect.arrayContaining([
    expect.objectContaining({
      id: historicalMessage.id,
      content: historicalMessage.content,
      client_message_id: 'client-history-1',
      read_at: '2026-04-20T12:10:00.000Z',
      read_by: ['u1'],
      media_processed_at: '2026-04-20T12:05:00.000Z',
      thumbnail_path: 'dm/c1/thumb.webp',
    }),
  ]));
  expect(result.current.hasMore).toBe(true);
  expect(result.current.hasNewer).toBe(true);

  await act(async () => {
    await expect(result.current.loadMessageWindow('00000000-0000-4000-8000-000000000032')).resolves.toBe(false);
  });
  expect(result.current.messages).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: historicalMessage.id }),
  ]));
});

test('defers unread message marking until the view records the read position', async () => {
  const unreadMessage = {
    id: 'm1',
    conversation_id: 'conv1',
    sender_id: 'u2',
    content: 'hello',
    message_type: 'text',
    read_by: null,
    created_at: '2026-04-21T12:00:00.000Z',
    updated_at: '2026-04-21T12:00:00.000Z',
    reactions: {},
  };

  workingClient.from.mockImplementation(() =>
    createQuery({
      select: jest.fn(function () { return this; }),
      eq: jest.fn(function () { return this; }),
      order: jest.fn(function () { return this; }),
      limit: jest.fn().mockResolvedValue({ data: [unreadMessage], error: null }),
    }) as any
  );

  const { result } = renderHook(() => useDirectMessages(), { wrapper: DirectMessagesProvider });

  await waitFor(() => expect(result.current.loading).toBe(false));

  await act(async () => {
    result.current.setCurrentConversation('conv1');
  });

  await waitFor(() => {
    expect(result.current.messages).toHaveLength(1);
  });
  expect(markDMMessagesRead).not.toHaveBeenCalled();

  await act(async () => {
    await result.current.markAsRead('conv1');
  });

  await waitFor(() => {
    expect(markDMMessagesRead).toHaveBeenCalledWith('conv1');
  });
});

test('ignores stale message fetches after switching conversations', async () => {
  const staleFetch = createDeferred<{ data: unknown[]; error: null }>();
  const conv1Message = {
    id: 'm1',
    conversation_id: 'conv1',
    sender_id: 'u1',
    content: 'old thread',
    message_type: 'text',
    created_at: '2026-04-21T12:00:00.000Z',
    updated_at: '2026-04-21T12:00:00.000Z',
    reactions: {},
  };
  const conv2Message = {
    id: 'm2',
    conversation_id: 'conv2',
    sender_id: 'u1',
    content: 'new thread',
    message_type: 'text',
    created_at: '2026-04-21T12:01:00.000Z',
    updated_at: '2026-04-21T12:01:00.000Z',
    reactions: {},
  };

  workingClient.from
    .mockImplementationOnce(() =>
      createQuery({
        limit: jest.fn(() => staleFetch.promise),
      }) as any
    )
    .mockImplementationOnce(() =>
      createQuery({
        limit: jest.fn().mockResolvedValue({ data: [conv2Message], error: null }),
      }) as any
    );

  const { result } = renderHook(() => useDirectMessages(), { wrapper: DirectMessagesProvider });

  await waitFor(() => expect(result.current.loading).toBe(false));

  await act(async () => {
    result.current.setCurrentConversation('conv1');
  });

  await waitFor(() => expect(workingClient.from).toHaveBeenCalledTimes(1));

  await act(async () => {
    result.current.setCurrentConversation('conv2');
  });

  await waitFor(() => expect(result.current.messages.map(message => message.id)).toEqual(['m2']));

  await act(async () => {
    staleFetch.resolve({ data: [conv1Message], error: null });
  });

  expect(result.current.messages.map(message => message.id)).toEqual(['m2']);
});

test('loads DM history with a stable created_at and id cursor while preserving local failures', async () => {
  const boundaryCreatedAt = '2026-04-21T10:00:00.000Z';
  const boundaryId = '00000000-0000-0000-0000-000000000100';
  const newerBoundaryId = '00000000-0000-0000-0000-000000000200';
  const olderBoundaryId = '00000000-0000-0000-0000-000000000050';
  const makeMessage = (id: string, createdAt: string) => ({
    id,
    conversation_id: 'conv1',
    sender_id: 'u2',
    content: id,
    message_type: 'text',
    created_at: createdAt,
    updated_at: createdAt,
    reactions: {},
  });
  const initialMessages = [
    ...Array.from({ length: 38 }, (_, index) => makeMessage(
      `00000000-0000-0000-0000-${String(1000 - index).padStart(12, '0')}`,
      new Date(Date.UTC(2026, 3, 21, 11, 0, 38 - index)).toISOString()
    )),
    makeMessage(newerBoundaryId, boundaryCreatedAt),
    makeMessage(boundaryId, boundaryCreatedAt),
  ];
  const initialQuery = createQuery({
    limit: jest.fn().mockResolvedValue({ data: initialMessages, error: null }),
  });
  const olderQuery = createQuery({
    limit: jest.fn().mockResolvedValue({
      data: [
        makeMessage(boundaryId, boundaryCreatedAt),
        makeMessage(olderBoundaryId, boundaryCreatedAt),
      ],
      error: null,
    }),
  });

  window.localStorage.setItem('shadowchat:outbox:dm:conv1', JSON.stringify([{
    id: 'failed-local',
    clientMessageId: 'failed-local',
    senderId: 'u1',
    content: 'offline draft',
    messageType: 'text',
    createdAt: '2026-04-20T09:00:00.000Z',
    failedAt: '2026-04-20T09:01:00.000Z',
  }]));
  workingClient.from.mockImplementationOnce(() => initialQuery as any);

  const { result } = renderHook(() => useDirectMessages(), { wrapper: DirectMessagesProvider });

  await waitFor(() => expect(result.current.loading).toBe(false));
  act(() => {
    result.current.setCurrentConversation('conv1');
  });
  await waitFor(() => expect(result.current.messages.some(message => message.id === boundaryId)).toBe(true));
  await waitFor(() => expect(result.current.messages.some(message => message.id === 'failed-local')).toBe(true));

  expect(initialQuery.order).toHaveBeenNthCalledWith(1, 'created_at', { ascending: false });
  expect(initialQuery.order).toHaveBeenNthCalledWith(2, 'id', { ascending: false });

  workingClient.from.mockImplementationOnce(() => olderQuery as any);
  await act(async () => {
    await result.current.loadOlderMessages();
  });

  expect(olderQuery.or).toHaveBeenCalledWith(
    `created_at.lt.${boundaryCreatedAt},and(created_at.eq.${boundaryCreatedAt},id.lt.${boundaryId})`
  );
  expect(olderQuery.order).toHaveBeenNthCalledWith(1, 'created_at', { ascending: false });
  expect(olderQuery.order).toHaveBeenNthCalledWith(2, 'id', { ascending: false });
  expect(olderQuery.lt).not.toHaveBeenCalled();
  expect(result.current.messages.filter(message => message.id === boundaryId)).toHaveLength(1);
  expect(result.current.messages.some(message => message.id === olderBoundaryId)).toBe(true);
  expect(result.current.messages.some(message => message.id === 'failed-local')).toBe(true);
});

test('bounds long DM history, protects unseen newer messages, and restores the latest window', async () => {
  const makePage = (pageIndex: number) => Array.from({ length: 40 }, (_, index) => {
    const sequence = pageIndex * 40 + index;
    const createdAt = new Date(Date.UTC(2026, 3, 22, 12, 0, 0) - sequence * 1000).toISOString();
    return {
      id: `00000000-0000-0000-0000-${String(999999999999 - sequence).padStart(12, '0')}`,
      conversation_id: 'conv1',
      sender_id: 'u2',
      content: `message ${sequence}`,
      message_type: 'text',
      created_at: createdAt,
      updated_at: createdAt,
      reactions: {},
    };
  });
  const latestPage = makePage(0);

  window.localStorage.setItem('shadowchat:outbox:dm:conv1', JSON.stringify([{
    id: 'failed-window-local',
    clientMessageId: 'failed-window-local',
    senderId: 'u1',
    content: 'keep this failed send',
    messageType: 'text',
    createdAt: '2026-04-20T09:00:00.000Z',
    failedAt: '2026-04-20T09:01:00.000Z',
  }]));
  workingClient.from.mockImplementationOnce(() => createQuery({
    limit: jest.fn().mockResolvedValue({ data: latestPage, error: null }),
  }) as any);

  const { result } = renderHook(() => useDirectMessages(), { wrapper: DirectMessagesProvider });

  await waitFor(() => expect(result.current.loading).toBe(false));
  act(() => {
    result.current.setCurrentConversation('conv1');
  });
  await waitFor(() => expect(result.current.messages.filter(message => !message.optimistic).length).toBe(40));
  await waitFor(() => expect(result.current.messages.some(message => message.id === 'failed-window-local')).toBe(true));

  for (let pageIndex = 1; pageIndex <= 5; pageIndex += 1) {
    workingClient.from.mockImplementationOnce(() => createQuery({
      limit: jest.fn().mockResolvedValue({ data: makePage(pageIndex), error: null }),
    }) as any);
    await act(async () => {
      await result.current.loadOlderMessages();
    });
  }

  const serverMessages = result.current.messages.filter(message => (
    !message.optimistic &&
    message.delivery_status !== 'sending' &&
    message.delivery_status !== 'failed'
  ));
  expect(serverMessages).toHaveLength(200);
  expect(result.current.messages.some(message => message.id === 'failed-window-local')).toBe(true);
  expect(result.current.hasNewer).toBe(true);

  await act(async () => {
    await result.current.markAsRead('conv1');
  });
  expect(markDMMessagesRead).not.toHaveBeenCalled();

  workingClient.from.mockImplementationOnce(() => createQuery({
    limit: jest.fn().mockResolvedValue({ data: latestPage, error: null }),
  }) as any);
  await act(async () => {
    await result.current.loadLatestMessages();
  });

  expect(result.current.hasNewer).toBe(false);
  expect(result.current.messages.filter(message => (
    !message.optimistic &&
    message.delivery_status !== 'sending' &&
    message.delivery_status !== 'failed'
  ))).toHaveLength(40);
  expect(result.current.messages.some(message => message.id === latestPage[0].id)).toBe(true);
  expect(result.current.messages.some(message => message.id === 'failed-window-local')).toBe(true);
});

describe('DirectMessagesView user search', () => {
  let dmSpy: jest.SpyInstance;
  let searchSpy: jest.SpyInstance;
  let allSpy: jest.SpyInstance;
  let startConversationMock: jest.Mock;
  let setCurrentConversationMock: jest.Mock;

  const user = {
    id: 'u2',
    username: 'bob',
    display_name: 'Bob',
    avatar_url: '',
    color: 'red',
    status: 'online',
  };

  beforeEach(() => {
    startConversationMock = jest.fn().mockResolvedValue('c1');
    setCurrentConversationMock = jest.fn();

    dmSpy = jest.spyOn(dmModule, 'useDirectMessages');
    dmSpy.mockReturnValue({
      conversations: [],
      currentConversation: null,
      messages: [],
      messagesConversationId: null,
      loading: false,
      setCurrentConversation: setCurrentConversationMock,
      startConversation: startConversationMock,
      sendMessage: jest.fn(),
      markAsRead: jest.fn(),
    } as any);

    searchSpy = jest.spyOn(searchModule, 'useUserSearch');
    searchSpy.mockReturnValue({ results: [user], loading: false, error: null });

    allSpy = jest.spyOn(allUsersModule, 'useAllUsers');
    allSpy.mockReturnValue({ users: [user], loading: false, error: null });

    (useAuth as jest.Mock).mockReturnValue({ profile: { id: 'u1' } });
  });

  afterEach(() => {
    dmSpy.mockRestore();
    searchSpy.mockRestore();
    allSpy.mockRestore();
  });

  test('selecting a user starts conversation and sets id', async () => {
    render(
      <DirectMessagesView
        onToggleSidebar={() => {}}
        currentView="dms"
        onViewChange={() => {}}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /start new conversation/i }));
    fireEvent.change(screen.getByPlaceholderText(/search people/i), { target: { value: 'bob' } });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /bob/i }));
    });

    expect(startConversationMock).toHaveBeenCalledWith('bob');
    await waitFor(() => expect(setCurrentConversationMock).toHaveBeenCalledWith('c1'));
  });

  test('shows no matching people when search has no available users', async () => {
    searchSpy.mockReturnValue({ results: [], loading: false, error: 'User not found' });
    allSpy.mockReturnValue({ users: [], loading: false, error: null });

    render(
      <DirectMessagesView
        onToggleSidebar={() => {}}
        currentView="dms"
        onViewChange={() => {}}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /start new conversation/i }));
    fireEvent.change(screen.getByPlaceholderText(/search people/i), { target: { value: 'alice' } });

    expect(await screen.findByText(/no matching people/i)).toBeInTheDocument();
    expect(startConversationMock).not.toHaveBeenCalled();
    expect(setCurrentConversationMock).not.toHaveBeenCalled();
  });

  test('displays all users when search empty', () => {
    allSpy.mockReturnValue({
      users: [user, { ...user, id: 'u3', username: 'alice', display_name: 'Alice' }],
      loading: false,
      error: null,
    });
    searchSpy.mockReturnValue({ results: [], loading: false, error: null });

    render(
      <DirectMessagesView
        onToggleSidebar={() => {}}
        currentView="dms"
        onViewChange={() => {}}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /start new conversation/i }));

    expect(screen.getByRole('button', { name: /bob/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /alice/i })).toBeInTheDocument();
  });

  test('new message picker excludes existing conversations and hidden users', () => {
    allSpy.mockReturnValue({
      users: [
        user,
        { ...user, id: 'u3', username: 'alice', display_name: 'Alice' },
        { ...user, id: 'u4', username: 'shado_ai', display_name: 'Shado', dm_discoverable: false },
      ],
      loading: false,
      error: null,
    });
    searchSpy.mockReturnValue({ results: [], loading: false, error: null });
    dmSpy.mockReturnValue({
      conversations: [{
        id: 'existing',
        other_user: user,
        last_message: null,
        unread_count: 0,
      }],
      currentConversation: null,
      messages: [],
      messagesConversationId: null,
      loading: false,
      setCurrentConversation: setCurrentConversationMock,
      startConversation: startConversationMock,
      sendMessage: jest.fn(),
      markAsRead: jest.fn(),
    } as any);

    render(
      <DirectMessagesView
        onToggleSidebar={() => {}}
        currentView="dms"
        onViewChange={() => {}}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /start new conversation/i }));

    expect(screen.queryByRole('button', { name: /bob/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /alice/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /shado/i })).not.toBeInTheDocument();
  });

  test('mobile inbox uses the shared nav instead of a header back button', async () => {
    const onViewChange = jest.fn();
    const { useIsDesktop } = jest.requireMock('../src/hooks/useIsDesktop') as {
      useIsDesktop: jest.Mock
    };
    useIsDesktop.mockReturnValue(false);

    render(
      <DirectMessagesView
        onToggleSidebar={() => {}}
        currentView="dms"
        onViewChange={onViewChange}
      />
    );

    expect(screen.queryByRole('button', { name: /back to chat/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^chat$/i }));

    expect(onViewChange).toHaveBeenCalledWith('chat');
  });

  test('mobile browser Back clears the selected thread when the route returns to the inbox', async () => {
    const { useIsDesktop } = jest.requireMock('../src/hooks/useIsDesktop') as {
      useIsDesktop: jest.Mock
    };
    useIsDesktop.mockReturnValue(false);
    const conversation = {
      id: 'c1',
      other_user: {
        id: 'u2',
        username: 'bob',
        display_name: 'Bob',
        avatar_url: '',
        color: 'red',
        status: 'online',
      },
      last_message: null,
      unread_count: 0,
    };
    dmSpy.mockReturnValue({
      conversations: [conversation],
      currentConversation: 'c1',
      messages: [],
      messagesConversationId: 'c1',
      loading: false,
      messagesLoading: false,
      loadingMore: false,
      hasMore: false,
      hasNewer: false,
      sending: false,
      setCurrentConversation: setCurrentConversationMock,
      startConversation: startConversationMock,
      sendMessage: jest.fn(),
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      toggleReaction: jest.fn(),
      markAsRead: jest.fn(),
      loadOlderMessages: jest.fn(),
      loadLatestMessages: jest.fn(),
      loadMessageWindow: jest.fn(),
    } as any);

    const { rerender } = render(
      <DirectMessagesView
        onToggleSidebar={() => {}}
        currentView="dms"
        onViewChange={() => {}}
        initialConversation="c1"
      />
    );

    setCurrentConversationMock.mockClear();
    rerender(
      <DirectMessagesView
        onToggleSidebar={() => {}}
        currentView="dms"
        onViewChange={() => {}}
      />
    );

    await waitFor(() => expect(setCurrentConversationMock).toHaveBeenCalledWith(null));
  });

  test('Retry refreshes the failed cursor and reveals this conversation without reopening it', async () => {
    const refresh = jest.fn().mockResolvedValue(null)
    const loadReadWindow = jest.fn().mockResolvedValue(true)
    const markRead = jest.fn()
    const row = {
      id: 'seen', conversation_id: 'retry-position', sender_id: 'u2', content: 'Visible after retry',
      attachments: [], reactions: [], read_by: ['u1'], created_at: '2026-09-30T12:00:00.000Z',
    }
    dmSpy.mockReturnValue({
      conversations: [{ id: 'retry-position', other_user: user, last_message: null, unread_count: 0 }],
      currentConversation: 'retry-position', messages: [row], messagesConversationId: 'retry-position',
      loading: false, messagesLoading: false, loadingMore: false, hasMore: false, hasNewer: false, sending: false,
      setCurrentConversation: setCurrentConversationMock, startConversation: startConversationMock,
      sendMessage: jest.fn(), editMessage: jest.fn(), deleteMessage: jest.fn(), toggleReaction: jest.fn(),
      markAsRead: jest.fn(), loadOlderMessages: jest.fn(), loadLatestMessages: jest.fn(), loadReadWindow,
    } as any)
    mockCursorState.mockReturnValue({ cursor: null, loading: true, error: new Error('unavailable'), markRead, refresh })
    const view = () => <DirectMessagesView onToggleSidebar={() => {}} currentView="dms" onViewChange={() => {}} initialConversation="retry-position" />
    const { rerender } = render(view())
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(markRead).not.toHaveBeenCalled()
    mockCursorState.mockReturnValue({cursor:null, loading:false, error:null, markRead, refresh})
    rerender(view())
    await waitFor(() => expect(loadReadWindow).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByTestId('dm-message-stack')).toBeVisible())
  })

  test('a saved DM return completes across loading and retrieval callback changes', async () => {
    const { saveMessageScrollAnchor } = await import('../src/lib/messageScrollAnchor')
    saveMessageScrollAnchor('u1', 'dm:restore-latch-test', { id: 'saved-return-row', offset: -15 })
    let resolveWindow!: (resolved: boolean) => void
    const windowResult = new Promise<boolean>(resolve => { resolveWindow = resolve })
    const loadMessageWindow = jest.fn(() => windowResult)
    const row = {
      id: 'saved-return-row', conversation_id: 'restore-latch-test', sender_id: 'u1', content: 'Saved return row',
      attachments: [], reactions: [], read_by: ['u1'], created_at: '2026-09-30T12:00:00.000Z',
    }
    const model = {
      conversations: [{ id: 'restore-latch-test', other_user: user, last_message: null, unread_count: 0 }],
      currentConversation: 'restore-latch-test', messages: [row], messagesConversationId: 'restore-latch-test',
      loading: false, messagesLoading: false, loadingMore: false, hasMore: false, hasNewer: false, sending: false,
      setCurrentConversation: setCurrentConversationMock, startConversation: startConversationMock,
      sendMessage: jest.fn(), editMessage: jest.fn(), deleteMessage: jest.fn(), toggleReaction: jest.fn(),
      markAsRead: jest.fn(), loadOlderMessages: jest.fn(), loadLatestMessages: jest.fn(),
      loadReadWindow: jest.fn().mockResolvedValue(true), loadMessageWindow,
    }
    dmSpy.mockImplementation(() => model as any)
    const originalRect = HTMLElement.prototype.getBoundingClientRect
    const geometry = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function(this: HTMLElement) {
      if (this.dataset.testid === 'dm-message-scroll') return { top: 0, bottom: 400, height: 400 } as DOMRect
      if (this.dataset.messageId === row.id) {
        const top = 700 - (this.closest('[data-testid="dm-message-scroll"]')?.scrollTop ?? 0)
        return { top, bottom: top + 60, height: 60 } as DOMRect
      }
      return originalRect.call(this)
    })
    try {
      const view = () => <DirectMessagesView onToggleSidebar={() => {}} currentView="dms" onViewChange={() => {}} initialConversation="restore-latch-test" />
      const { rerender } = render(view())
      await waitFor(() => expect(loadMessageWindow).toHaveBeenCalledWith(row.id))
      model.messagesLoading = true
      rerender(view())
      model.loadReadWindow = jest.fn().mockResolvedValue(true)
      model.messagesLoading = false
      rerender(view())
      await act(async () => { resolveWindow(true); await windowResult })
      await waitFor(() => expect(screen.getByTestId('dm-message-scroll')).toHaveAttribute('data-scroll-state', 'anchoredCatchup'))
      expect(loadMessageWindow).toHaveBeenCalledTimes(1)
      expect(screen.getByTestId('dm-message-scroll').scrollTop).toBe(715)
    } finally {
      geometry.mockRestore()
      saveMessageScrollAnchor('u1', 'dm:restore-latch-test', null)
    }
  })

  test('loading latest jumps to the committed DM window without cancellable smooth travel', async () => {
    const makeRow = (index: number) => ({
      id: `jump-${index}`, conversation_id: 'latest-jump-test', sender_id: 'u1', content: `Latest row ${index}`,
      attachments: [], reactions: [], read_by: ['u1'], created_at: `2026-09-30T12:${String(index % 60).padStart(2, '0')}:00.000Z`,
    })
    let resolveLatest!: () => void
    const latest = new Promise<void>(resolve => { resolveLatest = resolve })
    const model = {
      conversations: [{ id: 'latest-jump-test', other_user: user, last_message: null, unread_count: 0 }],
      currentConversation: 'latest-jump-test', messages: [makeRow(1)], messagesConversationId: 'latest-jump-test',
      loading: false, messagesLoading: false, loadingMore: false, hasMore: false, hasNewer: true, sending: false,
      setCurrentConversation: setCurrentConversationMock, startConversation: startConversationMock,
      sendMessage: jest.fn(), editMessage: jest.fn(), deleteMessage: jest.fn(), toggleReaction: jest.fn(),
      markAsRead: jest.fn(), loadOlderMessages: jest.fn(), loadLatestMessages: jest.fn(() => latest),
    }
    dmSpy.mockImplementation(() => model as any)
    const height = jest.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function(this: HTMLElement) {
      return this.dataset.testid === 'dm-message-scroll' ? this.querySelectorAll('[data-message-id]').length * 100 : 0
    })
    const client = jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400)
    const originalScrollTo = HTMLElement.prototype.scrollTo
    const scrollTo = jest.fn(function(this: HTMLElement, options: ScrollToOptions) {
      this.scrollTop = options.top ?? 0
      // A browser emits native scroll events during a smooth journey, which used
      // to revoke follow before the jump reached the newly committed rows.
      if (options.behavior === 'smooth') {
        this.scrollTop /= 2
        fireEvent.scroll(this)
      }
    })
    HTMLElement.prototype.scrollTo = scrollTo as typeof HTMLElement.prototype.scrollTo
    try {
      render(<DirectMessagesView onToggleSidebar={() => {}} currentView="dms" onViewChange={() => {}} initialConversation="latest-jump-test" />)
      const button = await screen.findByRole('button', { name: 'Load latest messages' })
      fireEvent.click(button)
      expect(model.loadLatestMessages).toHaveBeenCalledTimes(1)
      scrollTo.mockClear()
      await act(async () => {
        model.messages = Array.from({length: 80}, (_, index) => makeRow(index + 1))
        model.hasNewer = false
        resolveLatest()
        await latest
      })
      const container = screen.getByTestId('dm-message-scroll')
      await waitFor(() => expect(container).toHaveAttribute('data-loaded-count', '80'))
      expect(container.scrollTop).toBe(7600)
      expect(scrollTo).toHaveBeenCalledWith({ top: 7600, behavior: 'auto' })
      expect(scrollTo.mock.calls.some(([options]) => options.behavior === 'smooth')).toBe(false)
    } finally {
      height.mockRestore()
      client.mockRestore()
      HTMLElement.prototype.scrollTo = originalScrollTo
    }
  })

  test('keeps a DM swipe in place when an older page arrives during contact', async () => {
    const row = { id: 'swipe-row', conversation_id: 'swipe-test', sender_id: 'u1', content: 'Visible row',
      attachments: [], reactions: [], read_by: ['u1'], created_at: '2026-10-01T12:00:00Z' }
    let resolveOlder!: () => void
    const loadOlderMessages = jest.fn(() => new Promise<void>(resolve => { resolveOlder = resolve }))
    const model = {
      conversations: [{id: 'swipe-test', other_user: user, last_message: null, unread_count: 0}],
      currentConversation: 'swipe-test', messages: [row], messagesConversationId: 'swipe-test',
      loading: false, messagesLoading: false, loadingMore: false, hasMore: true, hasNewer: false, sending: false,
      setCurrentConversation: setCurrentConversationMock, startConversation: startConversationMock,
      sendMessage: jest.fn(), editMessage: jest.fn(), deleteMessage: jest.fn(), toggleReaction: jest.fn(),
      markAsRead: jest.fn(), loadOlderMessages, loadLatestMessages: jest.fn(), loadReadWindow: jest.fn().mockResolvedValue(true),
    }
    dmSpy.mockImplementation(() => model as any)
    const view = () => <DirectMessagesView onToggleSidebar={() => {}} currentView="dms" onViewChange={() => {}} initialConversation="swipe-test" />
    const { rerender } = render(view())
    const container = screen.getByTestId('dm-message-scroll')
    await waitFor(() => expect(screen.getByTestId('dm-message-stack')).toHaveStyle({visibility: 'visible'}))
    Object.defineProperties(container, { scrollHeight: { value: 1500 }, clientHeight: { value: 400 } })
    let prependedHeight = 0
    const geometry = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function(this: HTMLElement) {
      const height = this === container ? 400 : 110
      const top = this === container ? 0 : this.dataset.messageId === row.id ? 175 + prependedHeight - container.scrollTop : 1000
      return { top, bottom: top + height, height, left: 0, right: 390, width: 390 } as DOMRect
    })
    try {
      fireEvent.touchStart(container, {touches: [{clientY: 210}]})
      container.scrollTop = 165
      fireEvent.scroll(container)
      await waitFor(() => expect(loadOlderMessages).toHaveBeenCalledTimes(1))
      container.scrollTop = 105
      fireEvent.scroll(container)
      await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)) })
      prependedHeight = 200
      model.messages = [{ ...row, id: 'older-row', content: 'Older row' }, row]
      rerender(view())
      expect(container.scrollTop).toBe(305)
    } finally {
      resolveOlder?.()
      fireEvent.touchEnd(container)
      geometry.mockRestore()
    }
  })

  test('a restored empty DM presents its greeting instead of remaining hidden while resolving', async () => {
    const loadReadWindow = jest.fn().mockResolvedValue(true)
    dmSpy.mockReturnValue({
      conversations: [{id: 'empty-ready-test', other_user: user, last_message: null, unread_count: 0}],
      currentConversation: 'empty-ready-test', messages: [], messagesConversationId: 'empty-ready-test',
      loading: false, messagesLoading: false, loadingMore: false, hasMore: false, hasNewer: false, sending: false,
      setCurrentConversation: setCurrentConversationMock, startConversation: startConversationMock,
      sendMessage: jest.fn(), editMessage: jest.fn(), deleteMessage: jest.fn(), toggleReaction: jest.fn(),
      markAsRead: jest.fn(), loadOlderMessages: jest.fn(), loadLatestMessages: jest.fn(), loadReadWindow,
    } as any)
    render(<DirectMessagesView onToggleSidebar={() => {}} currentView="dms" onViewChange={() => {}} initialConversation="empty-ready-test" />)
    await waitFor(() => expect(screen.getByTestId('dm-message-scroll')).toHaveAttribute('data-scroll-state', 'bottomPinned'))
    expect(screen.getByTestId('dm-message-stack')).toHaveStyle({visibility: 'visible'})
    expect(screen.getByText('Say hello to Bob')).toBeVisible()
    expect(loadReadWindow).toHaveBeenCalledTimes(1)
  })

  test('resumed bottom following retrieves an arrival deferred during contact without another scroll event', async () => {
    const row = { id: 'resume-row', conversation_id: 'follow-resume-test', sender_id: 'u1', content: 'Mounted row', attachments: [], reactions: [], read_by: ['u1'], created_at: '2026-10-01T12:00:00Z' }
    const model = {
      conversations: [{id: 'follow-resume-test', other_user: user, last_message: null, unread_count: 0}],
      currentConversation: 'follow-resume-test', messages: [row], messagesConversationId: 'follow-resume-test',
      loading: false, messagesLoading: false, loadingMore: false, hasMore: false, hasNewer: false, sending: false,
      setCurrentConversation: setCurrentConversationMock, startConversation: startConversationMock,
      sendMessage: jest.fn(), editMessage: jest.fn(), deleteMessage: jest.fn(), toggleReaction: jest.fn(),
      markAsRead: jest.fn(), loadOlderMessages: jest.fn(), loadLatestMessages: jest.fn().mockResolvedValue(undefined),
    }
    dmSpy.mockImplementation(() => model as any)
    const view = () => <DirectMessagesView onToggleSidebar={() => {}} currentView="dms" onViewChange={() => {}} initialConversation="follow-resume-test" />
    const {rerender} = render(view())
    await waitFor(() => expect(screen.getByTestId('dm-message-scroll')).toHaveAttribute('data-following-latest', 'true'))
    await waitFor(() => expect(screen.getByTestId('dm-message-stack')).toHaveStyle({visibility: 'visible'}))
    const container = screen.getByTestId('dm-message-scroll')
    fireEvent.touchStart(container, {touches: [{clientX: 120, clientY: 160}]})
    expect(container).toHaveAttribute('data-following-latest', 'false')
    model.hasNewer = true
    rerender(view())
    expect(model.loadLatestMessages).not.toHaveBeenCalled()
    fireEvent.touchEnd(container, {touches: []})
    await waitFor(() => expect(model.loadLatestMessages).toHaveBeenCalledTimes(1))
    expect(container).toHaveAttribute('data-following-latest', 'true')
  })

  test('failed exact-message targets focus the thread header and can retry after reopening', async () => {
    const { useIsDesktop } = jest.requireMock('../src/hooks/useIsDesktop') as {
      useIsDesktop: jest.Mock
    };
    useIsDesktop.mockReturnValue(false);
    const loadMessageWindow = jest.fn().mockResolvedValue(false);
    const conversation = {
      id: 'c1',
      other_user: {
        id: 'u2',
        username: 'bob',
        display_name: 'Bob',
        avatar_url: '',
        color: 'red',
        status: 'online',
      },
      last_message: null,
      unread_count: 0,
    };
    dmSpy.mockReturnValue({
      conversations: [conversation],
      currentConversation: 'c1',
      messages: [],
      messagesConversationId: 'c1',
      loading: false,
      messagesLoading: false,
      loadingMore: false,
      hasMore: false,
      hasNewer: false,
      sending: false,
      setCurrentConversation: setCurrentConversationMock,
      startConversation: startConversationMock,
      sendMessage: jest.fn(),
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      toggleReaction: jest.fn(),
      markAsRead: jest.fn(),
      loadOlderMessages: jest.fn(),
      loadLatestMessages: jest.fn(),
      loadMessageWindow,
    } as any);

    const { rerender } = render(
      <DirectMessagesView
        onToggleSidebar={() => {}}
        currentView="dms"
        onViewChange={() => {}}
        initialConversation="c1"
        initialMessageId="missing-message"
      />
    );

    await waitFor(() => expect(loadMessageWindow).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Back to direct messages' })).toHaveFocus());
    expect(screen.getAllByRole('status').some(status => /message is no longer available/i.test(status.textContent ?? ''))).toBe(true);
    expect(screen.getByRole('button', { name: 'Jump to latest' })).toBeEnabled();

    rerender(
      <DirectMessagesView
        onToggleSidebar={() => {}}
        currentView="dms"
        onViewChange={() => {}}
        initialConversation="c1"
      />
    );
    rerender(
      <DirectMessagesView
        onToggleSidebar={() => {}}
        currentView="dms"
        onViewChange={() => {}}
        initialConversation="c1"
        initialMessageId="missing-message"
      />
    );

    await waitFor(() => expect(loadMessageWindow).toHaveBeenCalledTimes(2));

    let resolveStaleTarget!: (value: boolean) => void;
    loadMessageWindow.mockImplementationOnce(() => new Promise<boolean>(resolve => { resolveStaleTarget = resolve; }));
    loadMessageWindow.mockResolvedValueOnce(true);
    rerender(
      <DirectMessagesView onToggleSidebar={() => {}} currentView="dms" onViewChange={() => {}}
        initialConversation="c1" initialMessageId="old-pending-target" />
    );
    await waitFor(() => expect(loadMessageWindow).toHaveBeenCalledTimes(3));
    rerender(
      <DirectMessagesView onToggleSidebar={() => {}} currentView="dms" onViewChange={() => {}}
        initialConversation="c1" initialMessageId="new-target" />
    );
    await waitFor(() => expect(loadMessageWindow).toHaveBeenCalledTimes(4));
    await act(async () => resolveStaleTarget(false));
    expect(screen.queryAllByRole('status').some(status => /message is no longer available/i.test(status.textContent ?? ''))).toBe(false);
  });

  test('shows inbox loading state instead of empty state while conversations restore', () => {
    dmSpy.mockReturnValue({
      conversations: [],
      currentConversation: null,
      messages: [],
      messagesConversationId: null,
      loading: true,
      messagesLoading: false,
      loadingMore: false,
      hasMore: false,
      sending: false,
      setCurrentConversation: setCurrentConversationMock,
      startConversation: startConversationMock,
      sendMessage: jest.fn(),
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      toggleReaction: jest.fn(),
      markAsRead: jest.fn(),
      loadOlderMessages: jest.fn(),
    } as any);

    render(
      <DirectMessagesView
        onToggleSidebar={() => {}}
        currentView="dms"
        onViewChange={() => {}}
      />
    );

    expect(screen.getByText(/loading direct messages/i)).toBeInTheDocument();
    expect(screen.queryByText(/no conversations yet/i)).not.toBeInTheDocument();
  });

  test('shows thread loading state instead of first-message prompt while messages restore', () => {
    const conversation = {
      id: 'c1',
      other_user: {
        id: 'u2',
        username: 'bob',
        display_name: 'Bob',
        avatar_url: '',
        color: 'red',
        status: 'online',
      },
      last_message: null,
      unread_count: 0,
    };

    dmSpy.mockReturnValue({
      conversations: [conversation],
      currentConversation: 'c1',
      messages: [],
      messagesConversationId: null,
      loading: false,
      messagesLoading: true,
      loadingMore: false,
      hasMore: false,
      sending: false,
      setCurrentConversation: setCurrentConversationMock,
      startConversation: startConversationMock,
      sendMessage: jest.fn(),
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      toggleReaction: jest.fn(),
      markAsRead: jest.fn(),
      loadOlderMessages: jest.fn(),
    } as any);

    render(
      <DirectMessagesView
        onToggleSidebar={() => {}}
        currentView="dms"
        onViewChange={() => {}}
      />
    );

    expect(screen.getByText(/loading messages/i)).toBeInTheDocument();
    expect(screen.queryByText(/say hello/i)).not.toBeInTheDocument();
  });

  test('keeps thread loading state during selected conversation transitions', () => {
    const conversation = {
      id: 'c1',
      other_user: {
        id: 'u2',
        username: 'bob',
        display_name: 'Bob',
        avatar_url: '',
        color: 'red',
        status: 'online',
      },
      last_message: null,
      unread_count: 0,
    };

    dmSpy.mockReturnValue({
      conversations: [conversation],
      currentConversation: 'c1',
      messages: [],
      messagesConversationId: null,
      loading: false,
      messagesLoading: false,
      loadingMore: false,
      hasMore: false,
      sending: false,
      setCurrentConversation: setCurrentConversationMock,
      startConversation: startConversationMock,
      sendMessage: jest.fn(),
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      toggleReaction: jest.fn(),
      markAsRead: jest.fn(),
      loadOlderMessages: jest.fn(),
    } as any);

    render(
      <DirectMessagesView
        onToggleSidebar={() => {}}
        currentView="dms"
        onViewChange={() => {}}
      />
    );

    expect(screen.getByText(/loading messages/i)).toBeInTheDocument();
    expect(screen.queryByText(/say hello/i)).not.toBeInTheDocument();
  });

  test('shows first-message prompt after an empty selected thread finishes loading', () => {
    const conversation = {
      id: 'c1',
      other_user: {
        id: 'u2',
        username: 'bob',
        display_name: 'Bob',
        avatar_url: '',
        color: 'red',
        status: 'online',
      },
      last_message: null,
      unread_count: 0,
    };

    dmSpy.mockReturnValue({
      conversations: [conversation],
      currentConversation: 'c1',
      messages: [],
      messagesConversationId: 'c1',
      loading: false,
      messagesLoading: false,
      loadingMore: false,
      hasMore: false,
      sending: false,
      setCurrentConversation: setCurrentConversationMock,
      startConversation: startConversationMock,
      sendMessage: jest.fn(),
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      toggleReaction: jest.fn(),
      markAsRead: jest.fn(),
      loadOlderMessages: jest.fn(),
    } as any);

    render(
      <DirectMessagesView
        onToggleSidebar={() => {}}
        currentView="dms"
        onViewChange={() => {}}
      />
    );

    expect(screen.getByText(/say hello to bob/i)).toBeInTheDocument();
    expect(screen.queryByText(/loading messages/i)).not.toBeInTheDocument();
  });

  test.each(['image', 'video', 'file'] as const)('renders a %s caption alongside the DM attachment', async message_type => {
    const caption = 'Caption sent with the DM attachment';
    const content = message_type === 'image' ? caption : JSON.stringify({ name: 'clip.mp4', size: 12, type: 'video/mp4', caption });
    dmSpy.mockReturnValue({
      conversations: [{ id: 'c1', other_user: user, last_message: null, unread_count: 0 }],
      currentConversation: 'c1',
      messages: [{
        id: 'caption-m1', conversation_id: 'c1', sender_id: 'u1', content,
        message_type, file_url: 'https://example.com/clip.mp4', reactions: {}, read_by: ['u1'],
        created_at: '2026-09-30T12:00:00Z', updated_at: '2026-09-30T12:00:00Z',
        sender: { id: 'u1', username: 'me', display_name: 'Me' },
      }],
      messagesConversationId: 'c1', loading: false, messagesLoading: false, loadingMore: false,
      hasMore: false, sending: false, uploading: false,
      setCurrentConversation: setCurrentConversationMock, startConversation: startConversationMock,
      sendMessage: jest.fn(), editMessage: jest.fn(), deleteMessage: jest.fn(), toggleReaction: jest.fn(),
      markAsRead: jest.fn(), loadOlderMessages: jest.fn(),
    } as any);
    const { container } = render(<DirectMessagesView onToggleSidebar={() => {}} currentView="dms" onViewChange={() => {}} />);
    await waitFor(() => expect(screen.getByText(caption)).toBeVisible());
    if (message_type === 'video') expect(container.querySelector('video')).toHaveAttribute('src', 'https://example.com/clip.mp4');
    if (message_type === 'file') expect(screen.getByRole('link', { name: 'clip.mp4' })).toHaveAttribute('href', 'https://example.com/clip.mp4');
  });

  test('mobile thread keeps sparse messages bottom-aligned above the chat footer', () => {
    const { useIsDesktop } = jest.requireMock('../src/hooks/useIsDesktop') as {
      useIsDesktop: jest.Mock
    };
    useIsDesktop.mockReturnValue(false);

    const conversation = {
      id: 'c1',
      other_user: {
        id: 'u2',
        username: 'bob',
        display_name: 'Bob',
        avatar_url: '',
        color: 'red',
        status: 'online',
      },
      last_message: null,
      unread_count: 0,
    };

    dmSpy.mockReturnValue({
      conversations: [conversation],
      currentConversation: 'c1',
      messages: [{
        id: 'm1',
        conversation_id: 'c1',
        sender_id: 'u1',
        recipient_id: 'u2',
        content: 'hello from a sparse thread',
        message_type: 'text',
        file_url: null,
        audio_url: null,
        reactions: {},
        read_by: ['u1'],
        created_at: '2026-05-03T12:00:00.000Z',
        updated_at: '2026-05-03T12:00:00.000Z',
        sender: { id: 'u1', username: 'me', display_name: 'Me' },
      }],
      messagesConversationId: 'c1',
      loading: false,
      messagesLoading: false,
      loadingMore: false,
      hasMore: false,
      sending: false,
      uploading: false,
      setCurrentConversation: setCurrentConversationMock,
      startConversation: startConversationMock,
      sendMessage: jest.fn(),
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      toggleReaction: jest.fn(),
      markAsRead: jest.fn(),
      loadOlderMessages: jest.fn(),
    } as any);

    render(
      <DirectMessagesView
        onToggleSidebar={() => {}}
        currentView="dms"
        onViewChange={() => {}}
      />
    );

    expect(screen.getByTestId('dm-message-scroll')).toHaveClass(
      'pb-[calc(env(safe-area-inset-bottom)_+_var(--shadowchat-mobile-chat-footer-height,9.5rem)_+_var(--shadowchat-mobile-scroll-keyboard-inset,0px)_+_0.75rem)]'
    );
    expect(screen.getByTestId('dm-message-stack')).toHaveClass('min-h-full', 'justify-end');
    expect(screen.getByText('hello from a sparse thread')).toBeInTheDocument();
    expect(document.getElementById('dm-message-m1')).not.toHaveClass('[content-visibility:auto]');
  });

  test('does not render preserved message history while a conversation is blocked', () => {
    const { useIsDesktop } = jest.requireMock('../src/hooks/useIsDesktop') as {
      useIsDesktop: jest.Mock
    };
    useIsDesktop.mockReturnValue(true);

    dmSpy.mockReturnValue({
      conversations: [{
        id: 'c1',
        other_user: {
          id: 'u2',
          username: 'bob',
          display_name: 'Bob',
          avatar_url: '',
          color: 'red',
          status: 'online',
        },
        last_message: null,
        unread_count: 0,
        is_blocked: true,
        blocked_by_me: true,
      }],
      currentConversation: 'c1',
      messages: [{
        id: 'blocked-message',
        conversation_id: 'c1',
        sender_id: 'u2',
        recipient_id: 'u1',
        content: 'private history must stay hidden',
        message_type: 'text',
        reactions: {},
        read_by: ['u2'],
        created_at: '2026-07-10T12:00:00.000Z',
        updated_at: '2026-07-10T12:00:00.000Z',
        sender: { id: 'u2', username: 'bob', display_name: 'Bob' },
      }],
      messagesConversationId: 'c1',
      loading: false,
      messagesLoading: false,
      loadingMore: false,
      hasMore: false,
      sending: false,
      uploading: false,
      setCurrentConversation: setCurrentConversationMock,
      startConversation: startConversationMock,
      sendMessage: jest.fn(),
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      toggleReaction: jest.fn(),
      markAsRead: jest.fn(),
      loadOlderMessages: jest.fn(),
    } as any);

    render(
      <DirectMessagesView
        onToggleSidebar={() => {}}
        currentView="dms"
        onViewChange={() => {}}
      />
    );

    expect(screen.queryByText('private history must stay hidden')).not.toBeInTheDocument();
    expect(screen.getAllByText(/you blocked this user/i).length).toBeGreaterThan(0);
  });

  test('keeps the mobile DM composer enabled while a send is pending so iOS preserves keyboard focus', () => {
    const { useIsDesktop } = jest.requireMock('../src/hooks/useIsDesktop') as {
      useIsDesktop: jest.Mock
    };
    useIsDesktop.mockReturnValue(false);

    const conversation = {
      id: 'c1',
      other_user: {
        id: 'u2',
        username: 'bob',
        display_name: 'Bob',
        avatar_url: '',
        color: 'red',
        status: 'online',
      },
      last_message: null,
      unread_count: 0,
    };

    dmSpy.mockReturnValue({
      conversations: [conversation],
      currentConversation: 'c1',
      messages: [],
      messagesConversationId: 'c1',
      loading: false,
      messagesLoading: false,
      loadingMore: false,
      hasMore: false,
      sending: true,
      uploading: false,
      setCurrentConversation: setCurrentConversationMock,
      startConversation: startConversationMock,
      sendMessage: jest.fn(),
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      toggleReaction: jest.fn(),
      markAsRead: jest.fn(),
      loadOlderMessages: jest.fn(),
    } as any);

    render(
      <DirectMessagesView
        onToggleSidebar={() => {}}
        currentView="dms"
        onViewChange={() => {}}
      />
    );

    const composers = screen.getAllByRole('textbox') as HTMLTextAreaElement[];

    expect(composers).toHaveLength(1);
    expect(composers[0]).not.toBeDisabled();
  });

  test('mobile stale selected conversation stays recoverable after resume', async () => {
    const { useIsDesktop } = jest.requireMock('../src/hooks/useIsDesktop') as {
      useIsDesktop: jest.Mock
    };
    useIsDesktop.mockReturnValue(false);

    dmSpy.mockReturnValue({
      conversations: [],
      currentConversation: 'missing-conversation',
      messages: [],
      messagesConversationId: null,
      loading: false,
      messagesLoading: false,
      loadingMore: false,
      hasMore: false,
      sending: false,
      setCurrentConversation: setCurrentConversationMock,
      startConversation: startConversationMock,
      sendMessage: jest.fn(),
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      toggleReaction: jest.fn(),
      markAsRead: jest.fn(),
      loadOlderMessages: jest.fn(),
    } as any);

    render(
      <DirectMessagesView
        onToggleSidebar={() => {}}
        currentView="dms"
        onViewChange={() => {}}
      />
    );

    expect(screen.getByText(/conversation unavailable/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /back to direct messages/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /back to inbox/i }));

    await waitFor(() => expect(setCurrentConversationMock).toHaveBeenCalledWith(null));
  });
});

test('sends DM replies with reply_to in the insert payload', async () => {
  const insertFn = jest.fn(() => ({
    select: () => ({ single: () => Promise.resolve({ data: { id: '1' }, error: null }) })
  }));

  const { result } = renderHook(() => useDirectMessages(), { wrapper: DirectMessagesProvider });

  await waitFor(() => expect(result.current.loading).toBe(false));

  await act(async () => {
    result.current.setCurrentConversation('conv1');
  });
  await waitFor(() => expect(result.current.currentConversation).toBe('conv1'));
  await waitFor(() => expect(result.current.messagesLoading).toBe(false));

  workingClient.from.mockClear();
  workingClient.from.mockImplementationOnce(() => createQuery({ insert: insertFn }) as any);

  await act(async () => {
    await result.current.sendMessage('reply body', 'text', undefined, 'parent-message');
  });

  expect(insertFn).toHaveBeenCalledWith({
    conversation_id: 'conv1',
    sender_id: 'u1',
    client_message_id: expect.any(String),
    content: 'reply body',
    message_type: 'text',
    reply_to: 'parent-message',
  });
});

test('policy-rejected DM retains its local text without reconnect, repeated insert or recipient push', async () => {
  jest.requireMock('../src/lib/supabase').withTimeout.mockImplementation((promise: Promise<unknown>) => promise)
  const insertFn = jest.fn(() => ({ select: () => ({ single: () => Promise.resolve({
    data: null, error: { code: 'PT422', message: 'CONTENT_POLICY_REJECTED', status: 422 },
  }) }) }))
  const { result } = renderHook(() => useDirectMessages(), { wrapper: DirectMessagesProvider })
  await waitFor(() => expect(result.current.loading).toBe(false))
  await act(async () => result.current.setCurrentConversation('conv1'))
  await waitFor(() => expect(result.current.messagesLoading).toBe(false))
  workingClient.from.mockImplementationOnce(() => createQuery({ insert: insertFn }) as any)
  jest.mocked(runRealtimeRecovery).mockClear()
  jest.mocked(triggerDMPushNotification).mockClear()
  let rejected: unknown
    await act(async () => { try { await result.current.sendMessage('Rejected DM') } catch (error) { rejected = error } })
    expect(rejected).toEqual(expect.objectContaining({ message: expect.stringContaining('Edit it and try again') }))
  expect(insertFn).toHaveBeenCalledTimes(1)
  expect(runRealtimeRecovery).not.toHaveBeenCalledWith('send-error')
  expect(triggerDMPushNotification).not.toHaveBeenCalled()
  expect(result.current.messages).toEqual(expect.arrayContaining([expect.objectContaining({ content: 'Rejected DM', delivery_status: 'failed' })]))
})

test('hydrates failed DM sends from local storage and retries them with the same client id', async () => {
  const persistedClientMessageId = 'client-offline-1';
  const insertSuccess = jest.fn(() => ({
    select: () => ({ single: () => Promise.resolve({
      data: {
        id: 'server-message',
        conversation_id: 'conv1',
        sender_id: 'u1',
        client_message_id: persistedClientMessageId,
        content: 'offline note',
        message_type: 'text',
        reactions: {},
        created_at: '2026-05-29T12:00:00.000Z',
        updated_at: '2026-05-29T12:00:00.000Z',
      },
      error: null,
    }) })
  }));
  window.localStorage.setItem('shadowchat:outbox:dm:conv1', JSON.stringify([{
    id: persistedClientMessageId,
    clientMessageId: persistedClientMessageId,
    senderId: 'u1',
    content: 'offline note',
    messageType: 'text',
    createdAt: '2026-05-29T11:59:00.000Z',
    failedAt: '2026-05-29T12:00:00.000Z',
  }]));

  const { result } = renderHook(() => useDirectMessages(), { wrapper: DirectMessagesProvider });

  await waitFor(() => expect(result.current.loading).toBe(false));

  await act(async () => {
    result.current.setCurrentConversation('conv1');
  });
  await waitFor(() => expect(result.current.currentConversation).toBe('conv1'));
  await waitFor(() => expect(result.current.messagesLoading).toBe(false));

  await waitFor(() => expect(result.current.messages).toEqual(expect.arrayContaining([
    expect.objectContaining({
      id: persistedClientMessageId,
      content: 'offline note',
      delivery_status: 'failed',
    }),
  ])));

  workingClient.from.mockClear();
  workingClient.from.mockImplementation(() => createQuery({ insert: insertSuccess }) as any);

  await act(async () => {
    await result.current.retryFailedMessage(persistedClientMessageId);
  });

  expect(insertSuccess).toHaveBeenCalledWith(expect.objectContaining({
    client_message_id: persistedClientMessageId,
    content: 'offline note',
  }));
  expect(window.localStorage.getItem('shadowchat:outbox:dm:conv1')).toBeNull();

});

test('regression: ignores send completion from the previous conversation', async () => {
  const pendingInsert = createDeferred<{ data: any; error: null }>();
  const makeMessage = (id: string, conversation_id: string, content: string) => ({
    id, conversation_id, sender_id: 'u1', content, message_type: 'text', reactions: {},
    created_at: '2026-04-21T12:00:00.000Z', updated_at: '2026-04-21T12:00:00.000Z',
  });
  const a = makeMessage('a', 'conv1', 'existing A');
  const b = makeMessage('b', 'conv2', 'existing B');
  workingClient.from.mockImplementationOnce(() => createQuery({
    limit: jest.fn().mockResolvedValue({ data: [a], error: null }),
  }) as any);
  const { result } = renderHook(() => useDirectMessages(), { wrapper: DirectMessagesProvider });
  await waitFor(() => expect(result.current.loading).toBe(false));
  act(() => { result.current.setCurrentConversation('conv1'); });
  await waitFor(() => expect(result.current.messages.map(m => m.id)).toEqual(['a']));
  workingClient.from.mockImplementationOnce(() => createQuery({ single: jest.fn(() => pendingInsert.promise) }) as any);
  let sendingPromise!: Promise<any>;
  act(() => { sendingPromise = result.current.sendMessage('late A'); });
  await waitFor(() => expect(result.current.sending).toBe(true));
  await waitFor(() => expect(workingClient.from).toHaveBeenCalledTimes(2));
  workingClient.from.mockImplementationOnce(() => createQuery({
    limit: jest.fn().mockResolvedValue({ data: [b], error: null }),
  }) as any);
  act(() => { result.current.setCurrentConversation('conv2'); });
  await waitFor(() => expect(result.current.messages.map(m => m.id)).toEqual(['b']));
  await act(async () => {
    pendingInsert.resolve({ data: makeMessage('late-a', 'conv1', 'late A'), error: null });
    await sendingPromise;
  });
  expect(result.current.messagesConversationId).toBe('conv2');
  expect(result.current.messages.map(m => m.id)).toEqual(['b']);
});

test('accepts two durable DM intents before the first ack and tracks the remaining send', async () => {
  jest.requireMock('../src/lib/supabase').withTimeout.mockImplementation((promise: Promise<unknown>) => promise)
  const first = createDeferred<{ data: unknown; error: null }>()
  const second = createDeferred<{ data: unknown; error: null }>()
  const { result } = renderHook(() => useDirectMessages(), { wrapper: DirectMessagesProvider })
  await waitFor(() => expect(result.current.loading).toBe(false))
  act(() => result.current.setCurrentConversation('conv1'))
  await waitFor(() => expect(result.current.messagesLoading).toBe(false))
  workingClient.from.mockImplementationOnce(() => createQuery({ single: jest.fn(() => first.promise) }) as never)
  workingClient.from.mockImplementationOnce(() => createQuery({ single: jest.fn(() => second.promise) }) as never)
  const queued = jest.fn()
  let sendingFirst!: Promise<unknown>, sendingSecond!: Promise<unknown>
  act(() => {
    sendingFirst = result.current.sendMessage('one', 'text', undefined, undefined, undefined, { clientMessageId: 'dm-rapid-one', onQueued: queued })
    sendingSecond = result.current.sendMessage('two', 'text', undefined, undefined, undefined, { clientMessageId: 'dm-rapid-two', onQueued: queued })
  })
  expect(queued).toHaveBeenCalledTimes(2)
  expect(JSON.parse(localStorage.getItem('shadowchat:outbox:dm:conv1')!)).toHaveLength(2)
  await waitFor(() => expect(result.current.messages.filter(message => message.optimistic)).toHaveLength(2))
  await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
  const makeSent = (id: string) => ({ id, client_message_id: id, sender_id: 'u1', conversation_id: 'conv1', content: id, message_type: 'text', reactions: {}, created_at: '2026-09-30T12:00:00Z', updated_at: '2026-09-30T12:00:00Z' })
  await act(async () => { first.resolve({ data: makeSent('dm-rapid-one'), error: null }); await sendingFirst })
  expect(result.current.sending).toBe(true)
  await act(async () => { second.resolve({ data: makeSent('dm-rapid-two'), error: null }); await sendingSecond })
  expect(result.current.sending).toBe(false)
})


test('private DM retry uses owned prepared media after the first insert fails', async () => {
  (jest.requireMock("../src/lib/privateMediaUrls") as { PRIVATE_MEDIA_ENABLED: boolean }).PRIVATE_MEDIA_ENABLED = true;
  jest.requireMock('../src/lib/supabase').withTimeout.mockImplementation((promise: Promise<unknown>) => promise);
  const original='https://example.supabase.co/storage/v1/object/public/shadow-pin/owner/source.png';
  const owned='https://example.supabase.co/storage/v1/object/public/chat-uploads/u1/forwarded/dm-private-retry/image.png';
  const hook=renderHook(() => useDirectMessages(), { wrapper: DirectMessagesProvider });
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  await act(async () => { hook.result.current.setCurrentConversation('conv1'); });
  await waitFor(() => expect(hook.result.current.messagesLoading).toBe(false));
  mockPrepareMessageMedia.mockResolvedValue({content:'photo',fileUrl:owned,thumbnailUrl:owned});
  const response=jest.fn().mockResolvedValueOnce({data:null,error:{code:'42501',message:'temporary insert denied'}})
    .mockResolvedValueOnce({data:{id:'server-private',conversation_id:'conv1',sender_id:'u1',client_message_id:'dm-private-retry',content:'photo',message_type:'image',file_url:owned,created_at:'2026-10-26T12:00:00Z',updated_at:'2026-10-26T12:00:00Z'},error:null});
  const insert=jest.fn(() => ({select:()=>({single:response})}));
  workingClient.from.mockImplementation(()=>createQuery({insert}) as any);
  await act(async () => {
    await expect(hook.result.current.sendMessage('photo','image',original,undefined,original,{clientMessageId:'dm-private-retry'})).rejects.toBeDefined();
  });
  const saved=JSON.parse(localStorage.getItem('shadowchat:outbox:dm:conv1')!);
  expect(saved[0]).toMatchObject({clientMessageId:'dm-private-retry',fileUrl:owned,thumbnailUrl:owned});
  await act(async () => { await hook.result.current.retryFailedMessage('dm-private-retry'); });
  expect(mockPrepareMessageMedia).toHaveBeenNthCalledWith(2,expect.objectContaining({fileUrl:owned,thumbnailUrl:owned}));
  expect(insert).toHaveBeenLastCalledWith(expect.objectContaining({file_url:owned,thumbnail_url:owned}));
  expect(localStorage.getItem('shadowchat:outbox:dm:conv1')).toBeNull();
});

describe.each([['standard', dmModule]] as const)('%s DM reconnect', (_edition, edition) => {
  beforeEach(() => {
    (jest.requireMock('../src/lib/supabase').withTimeout as jest.Mock).mockImplementation(promise => promise);
  });

  test('retries a failed first join and reconciles the inbox and active thread after a gap', async () => {
    let rows: { id: string; conversation_id: string; created_at: string }[] = [];
    let inbox = [{ id: 'conv1' }];
    (fetchDMConversations as jest.Mock).mockImplementation(async () => inbox);
    workingClient.from.mockImplementation(() => createQuery({
      limit: jest.fn(async () => ({ data: [...rows], error: null })),
    }));
    const statuses: ((status: string) => Promise<void>)[] = [];
    workingClient.channel.mockImplementationOnce(() => { throw new Error('initial join failed'); })
      .mockImplementation(() => ({
        on: jest.fn().mockReturnThis(),
        subscribe: (callback: (status: string) => Promise<void>) => statuses.push(callback),
      }));
    jest.useFakeTimers();
    const hook = renderHook(() => edition.useDirectMessages(), { wrapper: edition.DirectMessagesProvider });
    try {
      await act(async () => {});
      act(() => hook.result.current.setCurrentConversation('conv1'));
      await act(async () => { await jest.advanceTimersByTimeAsync(1000); });
      expect(statuses).toHaveLength(1);
      await act(async () => { await statuses[0]('SUBSCRIBED'); });
      await act(async () => { await statuses[0]('CLOSED'); });
      inbox = [{ id: 'conv2' }, ...inbox];
      rows = [{ id: 'missed', conversation_id: 'conv1', created_at: '2026-12-01T10:00:00Z' }];
      await act(async () => { await jest.advanceTimersByTimeAsync(1000); });
      expect(statuses).toHaveLength(2);
      (fetchDMConversations as jest.Mock).mockRejectedValueOnce(new Error('temporarily offline'));
      await act(async () => { await statuses[1]('SUBSCRIBED'); });
      await act(async () => { await jest.advanceTimersByTimeAsync(500); });
      expect(hook.result.current.conversations.map(c => c.id)).toEqual(['conv2', 'conv1']);
      expect(hook.result.current.messages.map(m => m.id)).toEqual(['missed']);
      expect(markDMMessagesReadThrough).toHaveBeenCalledTimes(0);
    } finally {
      hook.unmount();
      jest.useRealTimers();
    }
  });

  test('exhausted catch-up reports offline and a manual retry restores live state', async () => {
    const statuses: ((status: string) => Promise<void>)[] = [];
    workingClient.channel.mockImplementation(() => ({
      on: jest.fn().mockReturnThis(),
      subscribe: (callback: (status: string) => Promise<void>) => statuses.push(callback),
    }));
    jest.useFakeTimers();
    const hook = renderHook(() => edition.useDirectMessages(), { wrapper: edition.DirectMessagesProvider });
    try {
      await act(async () => {});
      expect(hook.result.current.recoveryState).toBe('connecting');
      (fetchDMConversations as jest.Mock).mockRejectedValue(new Error('offline'));
      await act(async () => { await statuses[0]('SUBSCRIBED'); });
      expect(hook.result.current.recoveryState).toBe('recovering');
      await act(async () => { await jest.advanceTimersByTimeAsync(30000); });
      expect(hook.result.current.recoveryState).toBe('offline');
      expect(fetchDMConversations).toHaveBeenCalledTimes(5);
      (fetchDMConversations as jest.Mock).mockResolvedValue([{ id: 'restored' }]);
      await act(async () => { hook.result.current.retryRecovery?.(); });
      expect(hook.result.current.recoveryState).toBe('recovering');
      await act(async () => { await statuses[1]('SUBSCRIBED'); });
      expect(hook.result.current.recoveryState).toBe('live');
      expect(hook.result.current.conversations.map(c => c.id)).toEqual(['restored']);
    } finally {
      hook.unmount();
      jest.useRealTimers();
    }
  });

  test('an outgoing partial read never clears the entire conversation notification tray', async () => {
    const cleared = jest.spyOn(await import('../src/lib/appBadge'), 'clearDMNotifications').mockResolvedValue(undefined)
    try {
      const mine = { id: 'my-row', conversation_id: 'conv1', sender_id: 'u1', created_at: '2026-12-01T10:00:00Z' }
      workingClient.from.mockImplementation(() => createQuery({limit: jest.fn().mockResolvedValue({data:[mine],error:null})}))
      const hook = renderHook(() => edition.useDirectMessages(), {wrapper: edition.DirectMessagesProvider})
      await act(async () => { hook.result.current.setCurrentConversation('conv1') })
      await waitFor(() => expect(hook.result.current.messages.map(message => message.id)).toContain(mine.id))
      await act(async () => { await hook.result.current.markAsRead('conv1', mine.id) })
      expect(markDMMessagesReadThrough).toHaveBeenCalledWith('conv1', mine.id)
      expect(cleared).not.toHaveBeenCalled()
      hook.unmount()
    } finally { cleared.mockRestore() }
  })

  test('a delayed initial client cannot take ownership back from a foreground rejoin', async () => {
    const delayed = createDeferred<WorkingClient>();
    (getWorkingClient as jest.Mock).mockReturnValueOnce(delayed.promise);
    const statuses: ((status: string) => Promise<void>)[] = [];
    workingClient.channel.mockImplementation(() => ({
      on: jest.fn().mockReturnThis(),
      subscribe: (callback: (status: string) => Promise<void>) => statuses.push(callback),
    }));
    const hook = renderHook(() => edition.useDirectMessages(), { wrapper: edition.DirectMessagesProvider });
    await act(async () => { window.dispatchEvent(new Event('online')); });
    expect(statuses).toHaveLength(1);
    await act(async () => { delayed.resolve(workingClient); });
    expect(statuses).toHaveLength(1);
    (fetchDMConversations as jest.Mock).mockResolvedValue([{ id: 'arrived' }]);
    await act(async () => { await statuses[0]('SUBSCRIBED'); });
    expect(hook.result.current.conversations.map(c => c.id)).toEqual(['arrived']);
  });

  test('a foreground rejoin discovers newer messages without moving a historical reader', async () => {
    const old = { id: 'older', conversation_id: 'conv1', created_at: '2026-12-01T09:00:00Z' };
    const newer = { ...old, id: 'newer', created_at: '2026-12-01T10:00:00Z' };
    const query = createQuery({ data: [old] });
    query.in = jest.fn(() => query);
    query.limit = jest.fn(async (count: number) => ({ data: count === 1 ? [newer] : [old] }));
    workingClient.from.mockImplementation(() => query);
    const statuses: ((status: string) => Promise<void>)[] = [];
    workingClient.channel.mockImplementation(() => ({
      on: jest.fn().mockReturnThis(),
      subscribe: (callback: (status: string) => Promise<void>) => statuses.push(callback),
    }));
    const hook = renderHook(() => edition.useDirectMessages(), { wrapper: edition.DirectMessagesProvider });
    await act(async () => { hook.result.current.setCurrentConversation('conv1'); });
    await waitFor(() => expect(hook.result.current.messages.map(m => m.id)).toEqual(['older']));
    act(() => hook.result.current.setFollowingLatest(false));
    await act(async () => { window.dispatchEvent(new Event('online')); });
    await act(async () => { window.dispatchEvent(new Event('pageshow')); });
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(statuses).toHaveLength(2);
    await act(async () => { await statuses[1]('SUBSCRIBED'); });
    expect(hook.result.current.recoveryState).toBe('live');
    expect(hook.result.current.messages.map(m => m.id)).toEqual(['older']);
    expect(hook.result.current.hasNewer).toBe(true);
    expect(markDMMessagesReadThrough).toHaveBeenCalledTimes(0);
  });

  test('deduplicates replayed inserts while retrying their failed hydration', async () => {
    const row = { id: 'missed', conversation_id: 'conv1', sender_id: 'u2', created_at: '2026-12-01T10:00:00Z' };
    const hydrate = jest.fn().mockResolvedValueOnce({ error: new Error('transient') }).mockResolvedValue({ data: row });
    workingClient.from.mockImplementation(() => createQuery({
      limit: jest.fn(async () => ({ data: [] })), maybeSingle: hydrate,
    }));
    let insert!: (payload: { new: typeof row }) => void;
    workingClient.channel.mockImplementation(() => ({
      on: jest.fn(function(this: unknown, _kind: string, config: {event: string}, callback: typeof insert) {
        if (config.event === 'INSERT') insert = callback;
        return this;
      }), subscribe: jest.fn(),
    }));
    jest.useFakeTimers();
    const hook = renderHook(() => edition.useDirectMessages(), { wrapper: edition.DirectMessagesProvider });
    try {
      await act(async () => {});
      await act(async () => { hook.result.current.setCurrentConversation('conv1'); });
      await act(async () => { insert({new: row}); insert({new: row}); });
      await act(async () => { await jest.advanceTimersByTimeAsync(350); });
      expect(hook.result.current.messages.map(m => m.id)).toEqual(['missed']);
      expect(hydrate).toHaveBeenCalledTimes(2);
      expect(mockPlayMessage).toHaveBeenCalledTimes(1);
    } finally {
      hook.unmount();
      jest.useRealTimers();
    }
  });
});

test('a slow preflight cannot insert after a timed out message was returned to the outbox', async () => {
  const session = createDeferred<boolean>()
  const { result } = renderHook(() => useDirectMessages(), { wrapper: DirectMessagesProvider })
  await waitFor(() => expect(result.current.loading).toBe(false))
  await act(async () => result.current.setCurrentConversation('conv1'))
  await waitFor(() => expect(result.current.messagesLoading).toBe(false))
  jest.useFakeTimers()
  try {
    const insert = jest.fn()
    workingClient.from.mockImplementation(() => createQuery({ insert }) as any)
    jest.mocked(ensureSession).mockReturnValueOnce(session.promise)
    let outcome: unknown
    await act(async () => {
      const pending = result.current.sendMessage('held before insert').catch(error => { outcome = error })
      await jest.advanceTimersByTimeAsync(12_001)
      await pending
    })
    expect(outcome).toBeInstanceOf(Error)
    await act(async () => { session.resolve(true); await session.promise })
    expect(insert).not.toHaveBeenCalled()
    expect(result.current.messages.find(row => row.content === 'held before insert')?.delivery_status).toBe('failed')
  } finally { jest.useRealTimers() }
})

test('a late DM receipt stays unconfirmed until it arrives, cannot be discarded, and merges once', async () => {
  const insertResult = createDeferred<{data: any; error:null}>()
  const insert = jest.fn(() => ({ select: () => ({ single: () => insertResult.promise }) }))
  const { result } = renderHook(() => useDirectMessages(), { wrapper: DirectMessagesProvider })
  await waitFor(() => expect(result.current.loading).toBe(false))
  await act(async () => result.current.setCurrentConversation('conv1'))
  await waitFor(() => expect(result.current.messagesLoading).toBe(false))
  jest.useFakeTimers()
  try {
    workingClient.from.mockImplementation(() => createQuery({ insert }) as any)
    await act(async () => {
      const pending = result.current.sendMessage('late', 'text', undefined, undefined, undefined, {clientMessageId:'receipt-one'})
      await jest.advanceTimersByTimeAsync(12_001)
      await pending
    })
    const read = () => result.current.messages.filter(m => m.client_message_id === 'receipt-one')
    expect(read()).toEqual([expect.objectContaining({delivery_uncertain:true,delivery_status:'sending'})])
    act(() => result.current.discardFailedMessage('receipt-one'))
    expect(read()).toHaveLength(1)
    expect(JSON.parse(localStorage.getItem('shadowchat:outbox:dm:conv1')!)[0].deliveryUncertain).toBe(true)
    await act(async () => {
      insertResult.resolve({ data: {id:'receipt-server',client_message_id:'receipt-one',sender_id:'u1',conversation_id:'conv1',
        content:'late',message_type:'text',created_at:'2026-12-22T08:00:00.000Z',updated_at:'2026-12-22T08:00:00.000Z'}, error:null })
      await insertResult.promise
    })
    expect(read()).toEqual([expect.objectContaining({id:'receipt-server',delivery_status:'sent'})])
    expect(localStorage.getItem('shadowchat:outbox:dm:conv1')).toBeNull()
    expect(insert).toHaveBeenCalledTimes(1)
  } finally { jest.useRealTimers() }
})

test('an older page error is recoverable and a late page cannot stall the latest window', async () => {
  const data=Array.from({length:40}, (_,i)=>({
    id:'00000000-0000-0000-0000-'+String(i+1).padStart(12,'0'), conversation_id:'conv1',
    sender_id:'u2', message_type:'text', content:'hello',created_at:new Date(1700000000000-i*1000).toISOString(),
  }))
  const initial=()=>createQuery({limit:jest.fn().mockResolvedValue({data,error:null})})
  workingClient.from.mockImplementation(() => initial() as any)
  const {result} = renderHook(()=>useDirectMessages(), {wrapper:DirectMessagesProvider})
  await waitFor(()=>expect(result.current.loading).toBe(false))
  await act(async()=>result.current.setCurrentConversation('conv1'))
  await waitFor(()=>expect(result.current.messages).toHaveLength(40))
  workingClient.from.mockImplementationOnce(()=>createQuery({limit:jest.fn().mockRejectedValue(new Error('network'))}) as any)
  await act(async()=>result.current.loadOlderMessages())
  expect(result.current.pageError).toBe('older')
  expect(result.current.loadingMore).toBe(false)
  const late=createDeferred<{data:null;error:Error}>()
  workingClient.from.mockImplementationOnce(()=>createQuery({limit:jest.fn().mockReturnValue(late.promise)}) as any)
  await act(async()=>{ void result.current.loadOlderMessages(); await Promise.resolve() })
  expect(result.current.loadingMore).toBe(true)
  await act(async()=>result.current.loadLatestMessages())
  expect(result.current.loadingMore).toBe(false)
  await act(async()=>{late.resolve({data:null,error:new Error('retired')});await late.promise})
  expect(result.current.pageError).toBeNull()
  expect(result.current.messages).toHaveLength(40)
})
