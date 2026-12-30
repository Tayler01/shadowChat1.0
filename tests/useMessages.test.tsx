import { MessagesProvider as StreamlinedMessagesProvider, useMessages as useStreamlinedMessages } from '../apps/streamlined/src-overrides/hooks/useMessages';
jest.mock('../apps/streamlined/src-overrides/hooks/useAuth', () => jest.requireMock('../src/hooks/useAuth'));
jest.mock('../apps/streamlined/src-overrides/lib/supabase', () => jest.requireMock('../src/lib/supabase'));
import { render, renderHook, act, waitFor } from '@testing-library/react';
import {
  MessagesProvider,
  useMessages,
  prepareMessageData,
  insertMessage,
  refreshSessionAndRetry,
  setMessageReactionMembership,
  toggleMessageReactionForUser,
} from '../src/hooks/useMessages';
import * as messagesModule from '../src/hooks/useMessages';
import { useAuth } from '../src/hooks/useAuth';
import {
  supabase,
  removeUnusedChatUploadAsset,
  ensureSession,
  fetchGeneralChatMessageWindow,
  fetchGeneralChatThreadedWindow,
  fetchGeneralChatThreadSummaries,
  getWorkingClient,
  getRealtimeClient,
  isGeneralChatMessageWindowRpcUnavailable,
  isGeneralChatThreadRpcUnavailable,
  resolveGeneralChatThreadId,
  refreshSessionLocked,
} from '../src/lib/supabase';
import type { Message } from '../src/lib/supabase';
import { runRealtimeRecovery } from '../src/lib/realtimeRecovery';
import { triggerGroupPushNotification, triggerReactionPushNotification } from '../src/lib/push';

const mockPrivateDelivery = { enabled: false };
const mockPrivateRealtime = { enabled: false };
jest.mock('../src/lib/privateRealtimeChannels', () => ({ get PRIVATE_REALTIME_ENABLED() { return mockPrivateRealtime.enabled; } }));
const mockPrepareMessageMedia = jest.fn();
jest.mock('../src/lib/privateMediaUrls', () => ({
  parsePrivateMediaUrl: jest.requireActual('../src/lib/privateMediaUrls').parsePrivateMediaUrl,
  get PRIVATE_MEDIA_ENABLED() { return mockPrivateDelivery.enabled; } }));
jest.mock('../src/lib/privateMediaCopies', () => ({ prepareMessageMedia: (...args: unknown[]) => mockPrepareMessageMedia(...args) }));
jest.mock('../src/hooks/useAuth');
jest.mock('../src/hooks/useRealtimeRecovery', () => ({
  useRealtimeRecovery: jest.fn(),
}));
const mockPlayMessage = jest.fn();
const mockPlayReaction = jest.fn();
jest.mock('../src/hooks/useSoundEffects', () => ({
  useSoundEffects: () => ({ playMessage: mockPlayMessage, playReaction: mockPlayReaction }),
}));
jest.mock('../src/lib/push', () => ({
  triggerGroupPushNotification: jest.fn().mockResolvedValue(undefined),
  triggerReactionPushNotification: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../src/lib/realtimeRecovery', () => ({
  runRealtimeRecovery: jest.fn().mockResolvedValue({ ok: true, skipped: false, reason: 'channel-error' }),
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
      rpc: jest.fn(),
      auth: { getSession: jest.fn(), refreshSession: jest.fn() },
    },
    getWorkingClient: jest.fn(),
    removeUnusedChatUploadAsset: jest.fn().mockResolvedValue(undefined),
    getRealtimeClient: jest.fn(),
    fetchGeneralChatMessageWindow: jest.fn(),
    fetchGeneralChatThreadedWindow: jest.fn(),
    fetchGeneralChatThreadSummaries: jest.fn(),
    isGeneralChatMessageWindowRpcUnavailable: jest.fn(),
    isGeneralChatThreadRpcUnavailable: jest.fn(),
    resolveGeneralChatThreadId: jest.fn(),
    refreshSessionLocked: jest.fn(),
    ensureSession: jest.fn(),
    withTimeout: jest.fn((promise: Promise<unknown>) => promise),
  };
});

type SupabaseMock = jest.Mocked<typeof supabase>;
type WorkingClient = {
  from: jest.Mock;
  channel: jest.Mock;
  removeChannel: jest.Mock;
  rpc: jest.Mock;
  auth: {
    getSession: jest.Mock;
    refreshSession: jest.Mock;
  };
};

const createQuery = (overrides: Record<string, unknown> = {}) => {
  const query: Record<string, any> = {
    insert: jest.fn(() => query),
    select: jest.fn(() => query),
    single: jest.fn().mockResolvedValue({ data: [], error: null }),
    order: jest.fn(() => query),
    or: jest.fn(() => query),
    lt: jest.fn(() => query),
    gt: jest.fn(() => query),
    limit: jest.fn(() => query),
    update: jest.fn(() => query),
    delete: jest.fn(() => query),
    eq: jest.fn(() => query),
    is: jest.fn(() => query),
    retry: jest.fn(() => query),
    maybeSingle: jest.fn().mockResolvedValue({ data: { id: 'm1' }, error: null }),
    rpc: jest.fn(() => query),
  };

  Object.assign(query, overrides);
  return query;
};

const createThenableQuery = (
  result: { data: unknown; error: unknown },
  overrides: Record<string, unknown> = {}
) => {
  const query = createQuery(overrides);
  query.then = (onFulfilled: (value: typeof result) => unknown, onRejected?: (reason: unknown) => unknown) =>
    Promise.resolve(result).then(onFulfilled, onRejected);
  query.catch = (onRejected: (reason: unknown) => unknown) =>
    Promise.resolve(result).catch(onRejected);
  query.finally = (onFinally: () => void) =>
    Promise.resolve(result).finally(onFinally);
  return query;
};

const makeDbMessage = (id: string, createdAt: string, pinned = false) => ({
  id,
  user_id: 'u1',
  content: `Message ${id}`,
  message_type: 'text',
  reactions: {},
  pinned,
  pinned_by: null,
  pinned_at: pinned ? createdAt : null,
  created_at: createdAt,
  updated_at: createdAt,
  user: { id: 'u1', username: 'alice', display_name: 'Alice' },
}) as unknown as Message;

const makeLatestWindow = () => {
  const timestamp = '2026-05-03T12:00:00.000Z';
  return Array.from({ length: 40 }, (_, index) =>
    makeDbMessage(`m${String(index).padStart(2, '0')}`, timestamp)
  );
};

let workingClient: WorkingClient;

const configureWorkingClient = () => {
  workingClient = {
    from: jest.fn(() => createQuery()),
    channel: jest.fn(() => ({
      on: jest.fn().mockReturnThis(),
      subscribe: jest.fn(),
      send: jest.fn(),
      state: 'joined',
    })),
    removeChannel: jest.fn(),
    rpc: jest.fn(),
    auth: {
      getSession: jest.fn().mockResolvedValue({ data: { session: { access_token: 'token' } } }),
      refreshSession: jest.fn(),
    },
  };

  (getWorkingClient as jest.Mock).mockResolvedValue(workingClient);
  (getRealtimeClient as jest.Mock).mockReturnValue(workingClient);
  (refreshSessionLocked as jest.Mock).mockResolvedValue({
    data: { session: {} },
    error: null,
  });
  (fetchGeneralChatMessageWindow as jest.Mock).mockRejectedValue({
    code: 'PGRST202',
    message: 'Could not find function get_general_chat_message_window',
  });
  (isGeneralChatMessageWindowRpcUnavailable as jest.Mock).mockImplementation((error: any) =>
    error?.code === 'PGRST202' ||
    /get_general_chat_message_window|could not find/i.test(error?.message || '')
  );
  (fetchGeneralChatThreadedWindow as jest.Mock).mockRejectedValue({
    code: 'PGRST202',
    message: 'Could not find function get_general_chat_threaded_window',
  });
  (fetchGeneralChatThreadSummaries as jest.Mock).mockResolvedValue(new Map());
  (resolveGeneralChatThreadId as jest.Mock).mockResolvedValue(null);
  (isGeneralChatThreadRpcUnavailable as jest.Mock).mockImplementation((error: any) =>
    error?.code === 'PGRST202' || /general_chat_thread|could not find/i.test(error?.message || '')
  );
  (runRealtimeRecovery as jest.Mock).mockResolvedValue({ ok: true, skipped: false, reason: 'channel-error' });
};

beforeEach(() => {
  mockPrivateDelivery.enabled = false;
  mockPrivateRealtime.enabled = false;
  mockPrepareMessageMedia.mockReset();
  localStorage.clear();
  configureWorkingClient();
  (triggerGroupPushNotification as jest.Mock).mockResolvedValue(undefined);
});

describe('helper functions', () => {
  it('restores only the current user membership after a concurrent authoritative reaction update', () => {
    const original = makeDbMessage('m1', '2026-05-03T12:00:00.000Z')
    const optimistic = toggleMessageReactionForUser([original], 'm1', '😀', 'user1')
    const withConcurrentReaction = [{
      ...optimistic[0],
      reactions: {
        '😀': { count: 1, users: ['user2'] },
      },
    }] as Message[]

    const rolledBack = setMessageReactionMembership(
      withConcurrentReaction,
      'm1',
      '😀',
      'user1',
      false
    )

    expect(rolledBack[0].reactions).toEqual({
      '😀': { count: 1, users: ['user2'] },
    })
  })

  it('prepareMessageData trims content', () => {
    const result = prepareMessageData('u1', ' hi ', 'text');
    expect(result).toEqual({ user_id: 'u1', content: 'hi', message_type: 'text' });
  });

  it('prepareMessageData includes reply_to when provided', () => {
    const result = prepareMessageData('u1', 'hi', 'text', undefined, 'p1');
    expect(result).toEqual({
      user_id: 'u1',
      content: 'hi',
      message_type: 'text',
      reply_to: 'p1'
    });
  });

  it('prepareMessageData includes thumbnail metadata when provided', () => {
    const result = prepareMessageData('u1', '', 'image', 'https://example.com/full.png', undefined, undefined, 'https://example.com/thumb.png');
    expect(result).toMatchObject({
      user_id: 'u1',
      content: '',
      message_type: 'image',
      file_url: 'https://example.com/full.png',
      thumbnail_url: 'https://example.com/thumb.png',
    });
    expect(result.media_processed_at).toEqual(expect.any(String));
  });

  it('prepareMessageData stores video metadata and file url', () => {
    const result = prepareMessageData(
      'u1',
      '{"name":"clip.mp4","size":5,"type":"video/mp4"}',
      'video',
      'https://example.com/clip.mp4'
    );
    expect(result).toEqual({
      user_id: 'u1',
      content: '{"name":"clip.mp4","size":5,"type":"video/mp4"}',
      message_type: 'video',
      file_url: 'https://example.com/clip.mp4',
    });
  });

  it('insertMessage inserts through supabase', async () => {
    const insertMock = jest.fn(() => ({ select: () => ({ single: () => Promise.resolve({ data: { id: '1' } as any, error: null }) }) }));
    workingClient.from.mockReturnValueOnce(createQuery({ insert: insertMock }) as any);

    const { data, error } = await insertMessage({ user_id: 'u1', content: 'hi', message_type: 'text' });
    expect(insertMock).toHaveBeenCalledWith({ user_id: 'u1', content: 'hi', message_type: 'text' });
    expect(data).toEqual({ id: '1' });
    expect(error).toBeNull();
  });

  it('insertMessage falls back when production schema is missing client_message_id', async () => {
    const missingColumnInsert = jest.fn(() => ({
      select: () => ({
        single: () => Promise.resolve({
          data: null,
          error: {
            code: 'PGRST204',
            message: "Could not find the 'client_message_id' column of 'messages' in the schema cache",
          },
        }),
      }),
    }));
    const legacyInsert = jest.fn(() => ({
      select: () => ({
        single: () => Promise.resolve({ data: { id: '1' } as any, error: null }),
      }),
    }));
    workingClient.from
      .mockReturnValueOnce(createQuery({ insert: missingColumnInsert }) as any)
      .mockReturnValueOnce(createQuery({ insert: legacyInsert }) as any);

    const { data, error } = await insertMessage({
      user_id: 'u1',
      client_message_id: 'client-1',
      content: 'hi',
      message_type: 'text',
    });

    expect(missingColumnInsert).toHaveBeenCalledWith({
      user_id: 'u1',
      client_message_id: 'client-1',
      content: 'hi',
      message_type: 'text',
    });
    expect(legacyInsert).toHaveBeenCalledWith({
      user_id: 'u1',
      content: 'hi',
      message_type: 'text',
    });
    expect(data).toEqual({ id: '1' });
    expect(error).toBeNull();
  });

  it('reconciles an ambiguous insert response by client message id', async () => {
    const committed = makeDbMessage('committed', '2026-07-24T20:00:00.000Z')
    const insertQuery = createQuery({
      single: jest.fn().mockResolvedValue({
        data: null,
        error: { status: 503, message: 'Service unavailable' },
      }),
    })
    const reconcileQuery = createQuery({
      maybeSingle: jest.fn().mockResolvedValue({ data: committed, error: null }),
    })
    workingClient.from
      .mockReturnValueOnce(insertQuery as any)
      .mockReturnValueOnce(reconcileQuery as any)

    const result = await insertMessage({
      user_id: 'u1',
      content: 'hi',
      message_type: 'text',
      client_message_id: 'client-ambiguous',
    })

    expect(result).toEqual({ data: committed, error: null })
    expect(reconcileQuery.eq).toHaveBeenCalledWith('client_message_id', 'client-ambiguous')
    expect(reconcileQuery.retry).toHaveBeenCalledWith(false)
  })

  it('refreshSessionAndRetry refreshes and retries insert', async () => {
    const insertSpy = jest.spyOn(messagesModule, 'insertMessage').mockResolvedValueOnce({ data: { id: '1' } as any, error: null });

    const { data, error } = await refreshSessionAndRetry({ user_id: 'u1', content: 'hi', message_type: 'text' });

    expect(refreshSessionLocked).toHaveBeenCalled();
    expect(insertSpy).toHaveBeenCalled();
    expect(data).toEqual({ id: '1' });
    expect(error).toBeNull();
    insertSpy.mockRestore();
  });
});

describe('message fetching windows', () => {
  const user = { id: 'user1' } as any;

  beforeEach(() => {
    jest.resetAllMocks();
    configureWorkingClient();
    (useAuth as jest.Mock).mockReturnValue({
      user,
      profile: { id: user.id, username: 'alice', display_name: 'Alice' },
    });
    (ensureSession as jest.Mock).mockResolvedValue(true);
  });

  const renderWithLatestWindow = async (latestWindow = makeLatestWindow(), expectedRows = latestWindow.length) => {
    const pinnedQuery = createThenableQuery({ data: [], error: null });
    const latestQuery = createThenableQuery({
      data: [...latestWindow].reverse(),
      error: null,
    });
    workingClient.from
      .mockReturnValueOnce(pinnedQuery as any)
      .mockReturnValueOnce(latestQuery as any);

    const hook = renderHook(() => useMessages(), { wrapper: MessagesProvider });

    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    await waitFor(() => expect(hook.result.current.messages).toHaveLength(
      expectedRows
    ));

    return {
      ...hook,
      latestWindow,
      pinnedQuery,
      latestQuery,
    };
  };

  it('requests the latest window with deterministic timestamp and id ordering', async () => {
    const { latestQuery } = await renderWithLatestWindow();

    expect(fetchGeneralChatThreadedWindow).not.toHaveBeenCalled();
    expect(latestQuery.order).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(latestQuery.order).toHaveBeenCalledWith('id', { ascending: false });
    expect(latestQuery.is).not.toHaveBeenCalledWith('reply_to', null);
  });

  it('retains the root and its inline replies in chronological order', async () => {
    const root = makeDbMessage('root', '2026-05-03T12:00:00.000Z')
    const reply = { ...makeDbMessage('reply', '2026-05-03T12:01:00.000Z'), reply_to: root.id }
    const { result } = await renderWithLatestWindow([root, reply])

    expect(result.current.messages.map(message => message.id)).toEqual(['root', 'reply'])
  })

  it('merges realtime replies into the Lounge without leaving the feed', async () => {
    let broadcastHandler: ((payload: any) => void) | undefined
    workingClient.channel.mockImplementation(() => {
      const channel: any = {
        on: jest.fn((event: string, filter: any, handler: any) => {
          if (event === 'broadcast' && filter?.event === 'new_message') broadcastHandler = handler
          return channel
        }),
        subscribe: jest.fn(() => channel),
        send: jest.fn(),
        state: 'joined',
      }
      return channel
    })

    const root = makeDbMessage('root', '2026-05-03T12:00:00.000Z')
    const { result } = await renderWithLatestWindow([root])
    await waitFor(() => expect(broadcastHandler).toBeDefined())

    act(() => {
      broadcastHandler?.({
        payload: {
          ...makeDbMessage('reply', '2026-05-03T12:01:00.000Z'),
          reply_to: root.id,
        },
      })
    })

    expect(result.current.messages.map(message => message.id)).toEqual(['root', 'reply'])
  })

  it('keeps duplicate realtime reply events inline without thread calls or second subscriptions', async () => {
    let messageInsertHandler: ((payload: any) => void) | undefined
    workingClient.channel.mockImplementation(() => {
      const channel: any = {
        on: jest.fn((event: string, filter: any, handler: any) => {
          if (
            event === 'postgres_changes' &&
            filter?.event === 'INSERT' &&
            filter?.table === 'messages'
          ) {
            messageInsertHandler = handler
          }
          return channel
        }),
        subscribe: jest.fn(() => channel),
        send: jest.fn(),
        state: 'joined',
      }
      return channel
    })

    const root = makeDbMessage('root', '2026-05-03T12:00:00.000Z')
    const { result } = await renderWithLatestWindow([root])
    await waitFor(() => expect(messageInsertHandler).toBeDefined())

    const reply = {
      ...makeDbMessage('reply', '2026-05-03T12:01:00.000Z'),
      user_id: 'other-user',
      reply_to: root.id,
    } as Message
    workingClient.from.mockReturnValue(createQuery({
      maybeSingle: jest.fn().mockResolvedValue({ data: reply, error: null }),
    }) as any)
    await act(async () => {
      messageInsertHandler?.({ new: { id: reply.id } })
      messageInsertHandler?.({ new: { id: reply.id } })
    })
    await waitFor(() => expect(result.current.messages.map(message => message.id)).toEqual([root.id, reply.id]))
    expect(resolveGeneralChatThreadId).not.toHaveBeenCalled()
    expect(fetchGeneralChatThreadSummaries).not.toHaveBeenCalled()
    expect(workingClient.channel.mock.results[0].value.on).not.toHaveBeenCalledWith(
      'postgres_changes', expect.objectContaining({ table: 'general_chat_thread_replies' }), expect.any(Function)
    )
  })

  it('keeps a server receipt instead of restoring a duplicate failed inline reply', async () => {
    const confirmed = { ...makeDbMessage('receipt', '2026-05-03T12:00:00.000Z'), client_message_id: 'reply-client',
      user_id: 'user1', reply_to: 'parent', content: 'Confirmed reply' } as Message
    const entry = { id: 'reply-client', clientMessageId: 'reply-client', senderId: 'user1', createdAt: confirmed.created_at,
      content: 'Stale local preview', messageType: 'text', replyTo: 'parent' }
    const other = { ...entry, senderId: 'other-member' }
    localStorage.setItem('shadowchat:outbox:general', JSON.stringify([entry, other]))
    const { result } = await renderWithLatestWindow([confirmed])
    expect(result.current.messages[0]).toMatchObject({ id: 'receipt', content: 'Confirmed reply', delivery_status: 'sent' })
    expect(JSON.parse(localStorage.getItem('shadowchat:outbox:general')!)).toMatchObject([other])
    act(() => result.current.discardFailedMessage('reply-client'))
    expect(result.current.messages[0].id).toBe('receipt')
  })

  it('restores a failed nested reply when the parent is outside the window and retries the same intent', async () => {
    const entry = { id: 'send-id', clientMessageId: 'send-id', senderId: 'user1', createdAt: '2026-05-03T12:01:00Z',
      content: 'Still here', messageType: 'text', replyTo: 'older-parent' }
    localStorage.setItem('shadowchat:outbox:general', JSON.stringify([entry]))
    ;(triggerGroupPushNotification as jest.Mock).mockResolvedValue(undefined)
    const { result } = await renderWithLatestWindow([], 1)
    expect(result.current.messages[0]).toMatchObject({ reply_to: 'older-parent', delivery_status: 'failed' })
    const insert = jest.spyOn(messagesModule, 'insertMessage').mockImplementation(async payload =>
      ({ data: { ...makeDbMessage('receipt', '2026-05-03T12:02:00Z'), ...payload }, error: null }) as any)
    try {
      await act(async () => { await result.current.retryFailedMessage(entry.id) })
      expect(insert).toHaveBeenCalledWith(expect.objectContaining({ client_message_id: 'send-id', reply_to: 'older-parent' }))
      expect(result.current.messages).toMatchObject([{ id: 'receipt', delivery_status: 'sent' }])
      expect(localStorage.getItem('shadowchat:outbox:general')).toBeNull()
    } finally {
      insert.mockRestore()
    }
  })

  it.each([false, true])('checks the upload send receipt before discarding, committed %s', async committed => {
    const entry = {
      id: 'weather-id', clientMessageId: 'weather-id', senderId: 'user1', createdAt: '2026-05-03T12:01:00Z',
      content: 'Weather', messageType: 'image', uploadPath: 'user1/weather.png',
      fileUrl: 'https://example.supabase.co/storage/v1/object/public/chat-uploads/user1/weather.png',
    }
    localStorage.setItem('shadowchat:outbox:general', JSON.stringify([entry]))
    const { result } = await renderWithLatestWindow([], 1)
    const receipt = committed ? { ...makeDbMessage('receipt', entry.createdAt), client_message_id: entry.id,
      user_id: entry.senderId, file_url: entry.fileUrl } : null
    workingClient.from.mockReturnValue(createQuery({
      maybeSingle: jest.fn().mockResolvedValue({ data: receipt, error: null }),
    }))
    act(() => {
      result.current.discardFailedMessage(entry.id)
      result.current.discardFailedMessage(entry.id)
    })
    await waitFor(() => expect(localStorage.getItem('shadowchat:outbox:general')).toBeNull())
    if (committed) {
      expect(result.current.messages).toMatchObject([{ id: 'receipt', delivery_status: 'sent' }])
      expect(removeUnusedChatUploadAsset).not.toHaveBeenCalled()
    } else {
      expect(result.current.messages).toHaveLength(0)
      expect(removeUnusedChatUploadAsset).toHaveBeenCalledTimes(1)
      expect(removeUnusedChatUploadAsset).toHaveBeenCalledWith(entry.uploadPath)
    }
  })

  it('never requests an addition push if the confirmed toggle removed an already existing reaction', async () => {
    const nested = { ...makeDbMessage('nested', '2026-05-03T12:00:00Z'), reply_to: 'reply' }
    const { result } = await renderWithLatestWindow([nested])
    workingClient.rpc.mockResolvedValueOnce({ data: null, error: null })
    workingClient.from.mockReturnValueOnce(createQuery({
      maybeSingle: jest.fn().mockResolvedValue({ data: { reactions: {} }, error: null }),
    }))
    await act(async () => { await result.current.toggleReaction('nested', 'heart') })
    expect(result.current.messages[0].reactions.heart).toBeUndefined()
    expect(triggerReactionPushNotification).not.toHaveBeenCalled()
  })

  it('removes a reaction on a nested reply without requesting an addition push', async () => {
    const nested = { ...makeDbMessage('nested', '2026-05-03T12:00:00Z'), reply_to: 'reply',
      reactions: { heart: { count: 2, users: ['user1', 'other'] } } } as Message
    const { result } = await renderWithLatestWindow([nested])
    workingClient.rpc.mockResolvedValueOnce({ data: null, error: null })
    await act(async () => { await result.current.toggleReaction('nested', 'heart') })
    expect(result.current.messages[0].reactions.heart.users).toEqual(['other'])
    expect(triggerReactionPushNotification).not.toHaveBeenCalled()
  })

  it('regression: keeps a realtime root that arrives while the latest snapshot is in flight', async () => {
    let broadcastHandler: ((payload: any) => void) | undefined;
    workingClient.channel.mockImplementation(() => {
      const channel: any = {
        on: jest.fn((event: string, filter: any, handler: any) => {
          if (event === 'broadcast' && filter?.event === 'new_message') broadcastHandler = handler;
          return channel;
        }), subscribe: jest.fn(() => channel), send: jest.fn(), state: 'joined',
      };
      return channel;
    });
    const root = makeDbMessage('root', '2026-05-03T12:00:00.000Z');
    const { result } = await renderWithLatestWindow([root]);
    await waitFor(() => expect(broadcastHandler).toBeDefined());
    let resolveSnapshot!: (value: any) => void;
    const snapshotPromise = new Promise(resolve => { resolveSnapshot = resolve; });
    workingClient.from
      .mockReturnValueOnce(createThenableQuery({ data: [], error: null }) as any)
      .mockReturnValueOnce(createQuery({ then: (fulfilled: any, rejected: any) => snapshotPromise.then(fulfilled, rejected) }) as any);
    let refreshPromise!: Promise<void>;
    act(() => { refreshPromise = result.current.loadLatestMessages(); });
    await waitFor(() => expect(workingClient.from).toHaveBeenCalledTimes(4));
    const arriving = makeDbMessage('arriving', '2026-05-03T12:01:00.000Z');
    act(() => { broadcastHandler?.({ payload: arriving }); });
    await waitFor(() => expect(result.current.messages.some(m => m.id === arriving.id)).toBe(true));
    await act(async () => {
      resolveSnapshot({ data: [root], error: null });
      await refreshPromise;
    });
    expect(result.current.messages.some(m => m.id === arriving.id)).toBe(true);
  });
  it('loads the exact quoted reply through the flat window even when its parent is another reply', async () => {
    const { result } = await renderWithLatestWindow()
    const target = { ...makeDbMessage('reply', '2026-05-02T13:00:00.000Z'), reply_to: 'parent-reply' }
    ;(fetchGeneralChatMessageWindow as jest.Mock).mockResolvedValueOnce({
      messages: [target], pinnedMessages: [], hasOlder: true, hasNewer: true,
      windowMode: 'target', targetStatus: 'found', anchorStatus: 'not_requested',
    })
    await act(async () => {
      expect(await result.current.ensureMessageWindow(target.id)).toMatchObject(target)
    })
    expect(result.current.messages).toMatchObject([target])
    expect(fetchGeneralChatThreadedWindow).not.toHaveBeenCalled()
  })

  it('shows a pending reply in the Lounge and replaces it once on acknowledgement', async () => {
    const root = makeDbMessage('root', '2026-05-03T12:00:00.000Z')
    ;(triggerGroupPushNotification as jest.Mock).mockResolvedValue(undefined)
    const { result } = await renderWithLatestWindow([root])
    let finish!: () => void
    const hold = new Promise<void>(resolve => { finish = resolve })
    const insert = jest.spyOn(messagesModule, 'insertMessage').mockImplementationOnce(async payload => {
      await hold
      return { data: { ...makeDbMessage('reply', '2026-05-03T12:01:00.000Z'), ...payload }, error: null } as any
    })
    try {
      let sent!: Promise<unknown>
      act(() => { sent = result.current.sendMessage('A reply', 'text', undefined, root.id) })
      await waitFor(() => expect(insert).toHaveBeenCalled())
      expect(result.current.messages.find(row => row.reply_to === root.id)).toMatchObject({ delivery_status: 'sending' })
      await act(async () => { finish(); await sent })
      expect(result.current.messages.filter(row => row.reply_to === root.id)).toMatchObject([{ id: 'reply', delivery_status: 'sent' }])
    } finally {
      finish()
      insert.mockRestore()
    }
  })

  it('ignores an older page that finishes after a jump to latest', async () => {
    const { result } = await renderWithLatestWindow()
    let finish!: (value: unknown) => void
    const delayed = new Promise(resolve => { finish = resolve })
    const latest = makeDbMessage('latest', '2026-05-03T14:01:00.000Z')
    workingClient.from
      .mockReturnValueOnce(createThenableQuery({ data: [], error: null }) as any)
      .mockReturnValueOnce(createQuery({ then: (ok: any, fail: any) => delayed.then(ok, fail) }) as any)
      .mockReturnValueOnce(createThenableQuery({ data: [], error: null }) as any)
      .mockReturnValueOnce(createThenableQuery({ data: [latest], error: null }) as any)
    let loading!: Promise<void>
    act(() => { loading = result.current.loadOlderMessages() })
    await waitFor(() => expect(workingClient.from).toHaveBeenCalledTimes(4))
    await act(async () => { await result.current.loadLatestMessages() })
    await act(async () => {
      finish({ data: [makeDbMessage('old', '2026-05-02T10:00:00.000Z')], error: null })
      await loading
    })
    expect(result.current.messages.map(message => message.id)).toEqual(['latest'])
    expect(result.current.windowMode).toBe('latest')
    expect(result.current.loadingMore).toBe(false)
  })

  it.each([40, 41])('detects the real end of a full forward page with %i newer rows', async count => {
    const { result } = await renderWithLatestWindow()
    const old = makeDbMessage('old', '2026-05-01T12:00:00.000Z')
    ;(fetchGeneralChatMessageWindow as jest.Mock).mockResolvedValueOnce({
      messages: [old], pinnedMessages: [], hasOlder: false, hasNewer: true, windowMode: 'target', targetStatus: 'found',
    })
    await act(async () => { await result.current.ensureMessageWindow(old.id) })
    const rows = Array.from({ length: count }, (_, i) => makeDbMessage(`z-next-${String(i).padStart(2, '0')}`, old.created_at))
    const query = createThenableQuery({ data: rows, error: null })
    workingClient.from
      .mockReturnValueOnce(createThenableQuery({ data: [], error: null }))
      .mockReturnValueOnce(query)
    await act(async () => { await result.current.loadNewerMessages() })
    expect(query.limit).toHaveBeenCalledWith(41)
    expect(query.or).toHaveBeenCalledWith(
      `created_at.gt.${old.created_at},and(created_at.eq.${old.created_at},id.gt.${old.id})`
    )
    expect(result.current.messages).toHaveLength(41)
    expect(result.current.hasNewer).toBe(count > 40)
  })

  it('preserves a real arrival that races the last forward page and resumes at that page’s boundary', async () => {
    let deliver!: (payload: unknown) => void
    workingClient.channel.mockImplementation(() => {
      const channel: { on: jest.Mock; subscribe: jest.Mock; state: string } = {
        on: jest.fn((event: string, filter: any, handler: any) => {
          if (event === 'broadcast' && filter?.event === 'new_message') deliver = handler
          return channel
        }), subscribe: jest.fn(() => channel), state: 'joined',
      }
      return channel
    })
    const { result } = await renderWithLatestWindow()
    const old = makeDbMessage('old', '2026-05-01T12:00:00.000Z')
    ;(fetchGeneralChatMessageWindow as jest.Mock).mockResolvedValueOnce({
      messages: [old], pinnedMessages: [], hasOlder: true, hasNewer: true, windowMode: 'target', targetStatus: 'found',
    })
    await act(async () => { await result.current.ensureMessageWindow(old.id) })
    const first = makeDbMessage('first', '2026-05-02T12:00:00.000Z')
    const later = makeDbMessage('later', '2026-05-03T12:00:00.000Z')
    let finish!: (result: unknown) => void
    const request = new Promise(resolve => { finish = resolve })
    workingClient.from
      .mockReturnValueOnce(createThenableQuery({ data: [], error: null }))
      .mockReturnValueOnce(createQuery({ then: (ok: any, fail: any) => request.then(ok, fail) }))
    let loading!: Promise<void>
    act(() => { loading = result.current.loadNewerMessages() })
    await waitFor(() => expect(workingClient.from).toHaveBeenCalledTimes(4))
    act(() => { deliver({ payload: later }) })
    await act(async () => { finish({ data: [first], error: null }); await loading })
    expect(result.current.hasNewer).toBe(true)
    workingClient.from
      .mockReturnValueOnce(createThenableQuery({ data: [], error: null }))
      .mockReturnValueOnce(createThenableQuery({ data: [later], error: null }))
    await act(async () => { await result.current.loadNewerMessages() })
    expect(result.current.messages.map(row => row.id)).toEqual(['old', 'first', 'later'])
    expect(result.current.hasNewer).toBe(false)
  })

  it('does not treat repeated pins as a lost tail when history has exactly 300 regular rows', async () => {
    const { result } = await renderWithLatestWindow()
    const pins = Array.from({ length: 11 }, (_, i) => makeDbMessage(`pin-${i}`, '2026-05-01T12:00:00Z', true))
    for (let page = 0; page < 7; page++) {
      const rows = Array.from({ length: page === 6 ? 20 : 40 }, (_, i) =>
        makeDbMessage(`history-${page}-${i}`, `2026-05-02T1${9 - page}:00:00Z`))
      workingClient.from
        .mockReturnValueOnce(createThenableQuery({ data: pins, error: null }))
        .mockReturnValueOnce(createThenableQuery({ data: rows, error: null }))
      await act(async () => { await result.current.loadOlderMessages() })
    }
    expect(result.current.messages).toHaveLength(311)
    expect(result.current.messages.filter(row => row.pinned)).toHaveLength(11)
    expect(result.current.hasNewer).toBe(false)
  })

  it('loads older history with a created_at and id keyset when timestamps collide', async () => {
    const { result, latestWindow } = await renderWithLatestWindow();
    const anchor = latestWindow[0];
    const pinnedQuery = createThenableQuery({ data: [], error: null });
    const olderQuery = createThenableQuery({ data: [], error: null });
    workingClient.from
      .mockReturnValueOnce(pinnedQuery as any)
      .mockReturnValueOnce(olderQuery as any);

    await act(async () => {
      await result.current.loadOlderMessages();
    });

    expect(olderQuery.order).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(olderQuery.order).toHaveBeenCalledWith('id', { ascending: false });
    expect(olderQuery.or).toHaveBeenCalledWith(
      `created_at.lt.${anchor.created_at},and(created_at.eq.${anchor.created_at},id.lt.${anchor.id})`
    );
    expect(olderQuery.lt).not.toHaveBeenCalledWith('created_at', anchor.created_at);
  });

  it.each(['older window', 'manual latest window', 'own-account other-device arrival'])('marks newer realtime messages pending in %s and fetches them on explicit latest', async (mode) => {
    let broadcastHandler: ((payload: any) => void) | undefined;
    workingClient.channel.mockImplementation(() => {
      const channel: any = {
        on: jest.fn((event: string, filter: any, handler: any) => {
          if (event === 'broadcast' && filter?.event === 'new_message') {
            broadcastHandler = handler;
          }
          return channel;
        }),
        subscribe: jest.fn(() => channel),
        send: jest.fn(),
        state: 'joined',
      };
      return channel;
    });

    const { result } = await renderWithLatestWindow();
    await waitFor(() => expect(broadcastHandler).toBeDefined());

    if (mode === 'older window') {
      const pinnedQuery = createThenableQuery({ data: [], error: null });
      const olderQuery = createThenableQuery({ data: [], error: null });
      workingClient.from.mockReturnValueOnce(pinnedQuery as any).mockReturnValueOnce(olderQuery as any);
      await act(async () => { await result.current.loadOlderMessages(); });
      expect(result.current.windowMode).toBe('older');
    } else {
      act(() => result.current.setFollowingLatest?.(false));
      expect(result.current.windowMode).toBe('latest');
    }
    const retainedIds = result.current.messages.map(message => message.id);

    const realtimeMessage = {
      ...makeDbMessage('z-new', '2026-05-03T12:00:01.000Z'),
      user_id: mode === 'own-account other-device arrival' ? user.id : 'other-user',
    } as Message;

    await act(async () => {
      broadcastHandler?.({ payload: realtimeMessage });
    });

    await waitFor(() => expect(result.current.hasNewer).toBe(true));
    expect(result.current.messages.some(message => message.id === realtimeMessage.id)).toBe(false);
    expect(result.current.messages.map(message => message.id)).toEqual(retainedIds);
    const updatedLatest = [...result.current.messages, realtimeMessage];
    workingClient.from.mockReturnValueOnce(createThenableQuery({ data: [], error: null }) as any)
      .mockReturnValueOnce(createThenableQuery({ data: [...updatedLatest].reverse(), error: null }) as any);
    await act(async () => {
      result.current.setFollowingLatest?.(true);
      await result.current.loadLatestMessages();
    });
    expect(result.current.hasNewer).toBe(false);
    expect(result.current.messages.some(message => message.id === realtimeMessage.id)).toBe(true);
  });
});

describe('sendMessage', () => {
  const user = { id: 'user1' } as any;
  beforeEach(() => {
    jest.resetAllMocks();
    configureWorkingClient();
    (useAuth as jest.Mock).mockReturnValue({ user });
    (triggerGroupPushNotification as jest.Mock).mockResolvedValue(undefined);

    const sb = supabase as SupabaseMock;

    // default mock implementations
    sb.from.mockImplementation(() => createQuery() as any);
    sb.channel.mockReturnValue({
      on: jest.fn().mockReturnThis(),
      subscribe: jest.fn(),
      send: jest.fn(),
    } as any);
    sb.removeChannel.mockResolvedValue();
    sb.auth = {
      getSession: jest.fn().mockResolvedValue({ data: { session: { access_token: 'token' } } }),
      refreshSession: jest.fn(),
    } as any;
    (ensureSession as jest.Mock).mockResolvedValue(true);
  });

  it('calls ensureSession and inserts message', async () => {
    const insertSpy = jest
      .spyOn(messagesModule, 'insertMessage')
      .mockResolvedValueOnce({ data: { id: '1' } as any, error: null });

    const { result } = renderHook(() => useMessages(), { wrapper: MessagesProvider });

    await act(async () => {
      await result.current.sendMessage('hello');
    });

    expect(ensureSession).toHaveBeenCalled();
    expect(insertSpy).toHaveBeenCalled();
    insertSpy.mockRestore();
  });

  it('inserts message with reply_to', async () => {
    const insertSpy = jest
      .spyOn(messagesModule, 'insertMessage')
      .mockResolvedValueOnce({ data: { id: '1' } as any, error: null });

    const { result } = renderHook(() => useMessages(), { wrapper: MessagesProvider });

    await act(async () => {
      await result.current.sendMessage('hello', 'text', undefined, 'parent');
    });

    expect(insertSpy).toHaveBeenCalledWith({
      user_id: user.id,
      client_message_id: expect.any(String),
      content: 'hello',
      message_type: 'text',
      reply_to: 'parent'
    });
    insertSpy.mockRestore();
  });

  it('inserts audio message with correct type', async () => {
    const insertSpy = jest
      .spyOn(messagesModule, 'insertMessage')
      .mockResolvedValueOnce({ data: { id: '1' } as any, error: null });

    const { result } = renderHook(() => useMessages(), { wrapper: MessagesProvider });

    await act(async () => {
      await result.current.sendMessage('https://example.com/audio.webm', 'audio');
    });

    expect(insertSpy).toHaveBeenCalledWith({
      user_id: user.id,
      client_message_id: expect.any(String),
      content: '',
      message_type: 'audio',
      audio_url: 'https://example.com/audio.webm',
    });
    insertSpy.mockRestore();
  });

  it('refreshes session and retries on 401 insert error', async () => {
    const insertSpy = jest
      .spyOn(messagesModule, 'insertMessage')
      .mockResolvedValueOnce({
        data: null,
        error: { status: 401, message: 'unauthorized' },
      } as any);
    const retrySpy = jest
      .spyOn(messagesModule, 'refreshSessionAndRetry')
      .mockResolvedValueOnce({ data: { id: '1' } as any, error: null });

    const { result } = renderHook(() => useMessages(), { wrapper: MessagesProvider });

    await act(async () => {
      await result.current.sendMessage('hello');
    });

    expect(insertSpy).toHaveBeenCalled();
    expect(retrySpy).toHaveBeenCalled();
    insertSpy.mockRestore();
    retrySpy.mockRestore();
  });

  it('keeps a rejected message locally without auth retry, reconnect or recipient push', async () => {
    const insertSpy = jest.spyOn(messagesModule, 'insertMessage').mockResolvedValueOnce({
      data: null, error: { code: 'PT422', message: 'CONTENT_POLICY_REJECTED', status: 422 },
    } as any)
    const retrySpy = jest.spyOn(messagesModule, 'refreshSessionAndRetry')
    const { result } = renderHook(() => useMessages(), { wrapper: MessagesProvider })
    jest.mocked(runRealtimeRecovery).mockClear()
    jest.mocked(triggerGroupPushNotification).mockClear()
    let rejected: unknown
    await act(async () => { try { await result.current.sendMessage('Rejected text') } catch (error) { rejected = error } })
    expect(rejected).toEqual(expect.objectContaining({ message: expect.stringContaining('Edit it and try again') }))
    expect(insertSpy).toHaveBeenCalledTimes(1)
    expect(retrySpy).not.toHaveBeenCalled()
    expect(runRealtimeRecovery).not.toHaveBeenCalledWith('send-error')
    expect(triggerGroupPushNotification).not.toHaveBeenCalled()
    expect(result.current.messages).toEqual(expect.arrayContaining([expect.objectContaining({ content: 'Rejected text', delivery_status: 'failed' })]))
    insertSpy.mockRestore(); retrySpy.mockRestore()
  })

  it('does not issue overlapping retries after an ambiguous send failure', async () => {
    const insertSpy = jest
      .spyOn(messagesModule, 'insertMessage')
      .mockRejectedValueOnce(new Error('Database insert timeout after 10 seconds'))

    const { result } = renderHook(() => useMessages(), { wrapper: MessagesProvider })

    await expect(act(async () => {
      await result.current.sendMessage('hello')
    })).rejects.toThrow('Database insert timeout after 10 seconds')

    expect(insertSpy).toHaveBeenCalledTimes(1)
    expect(result.current.sending).toBe(false)
    insertSpy.mockRestore()
  })

  it('does not keep the composer locked while realtime recovery runs', async () => {
    const insertSpy = jest
      .spyOn(messagesModule, 'insertMessage')
      .mockRejectedValueOnce(new Error('Network request failed'))
    ;(runRealtimeRecovery as jest.Mock).mockReturnValueOnce(new Promise(() => undefined))

    const { result } = renderHook(() => useMessages(), { wrapper: MessagesProvider })

    await expect(act(async () => {
      await result.current.sendMessage('hello')
    })).rejects.toThrow('Network request failed')

    expect(result.current.sending).toBe(false)
    insertSpy.mockRestore()
  })
});

describe('realtime recovery', () => {
  const user = { id: 'user1' } as any;

  beforeEach(() => {
    jest.resetAllMocks();
    configureWorkingClient();
    (useAuth as jest.Mock).mockReturnValue({ user });
    (ensureSession as jest.Mock).mockResolvedValue(true);
  });

  it('uses a fresh channel topic when recovery resubscribes', async () => {
    const realtimeRecoveryMock = jest.requireMock('../src/hooks/useRealtimeRecovery') as {
      useRealtimeRecovery: jest.Mock
    };
    workingClient.channel.mockImplementation(() => ({
      on: jest.fn().mockReturnThis(),
      subscribe: jest.fn(),
      send: jest.fn(),
      state: 'closed',
    }));

    renderHook(() => useMessages(), { wrapper: MessagesProvider });

    await waitFor(() => expect(workingClient.channel.mock.calls.length).toBeGreaterThan(0));
    const initialChannelCalls = workingClient.channel.mock.calls.length;

    const recoveryHandler = realtimeRecoveryMock.useRealtimeRecovery.mock.calls[0]?.[0] as
      | ((result: { ok: true; skipped: false; reason: 'resume' }) => void)
      | undefined;
    expect(recoveryHandler).toBeDefined();

    act(() => {
      recoveryHandler?.({ ok: true, skipped: false, reason: 'resume' });
    });

    await waitFor(() => expect(workingClient.channel.mock.calls.length).toBeGreaterThan(initialChannelCalls));

    const topics = workingClient.channel.mock.calls.map(([topic]) => topic as string);
    expect(topics.every(topic => /^public:messages:user1:/.test(topic))).toBe(true);
    expect(new Set(topics).size).toBe(topics.length);
  });
});

describe('message actions', () => {
  const user = { id: 'user1' } as any;
  beforeEach(() => {
    jest.resetAllMocks();
    configureWorkingClient();
    (useAuth as jest.Mock).mockReturnValue({ user });
    (ensureSession as jest.Mock).mockResolvedValue(true);
  });


  it('accepts distinct durable intents while acknowledgements are pending and deduplicates the same intent', async () => {
    ;(triggerGroupPushNotification as jest.Mock).mockResolvedValue(undefined)
    const pending = new Map<string, (value: unknown) => void>()
    const insertSpy = jest.spyOn(messagesModule, 'insertMessage').mockImplementation(payload => new Promise(resolve => {
      pending.set(payload.client_message_id!, resolve as (value: unknown) => void)
    }))
    const { result } = renderHook(() => useMessages(), { wrapper: MessagesProvider })
    await waitFor(() => expect(result.current.loading).toBe(false))
    const queued = jest.fn()
    let first!: Promise<Message | null>, second!: Promise<Message | null>
    act(() => {
      first = result.current.sendMessage('first', 'text', undefined, undefined, undefined, { clientMessageId: 'rapid-one', onQueued: queued })
      second = result.current.sendMessage('second', 'text', undefined, undefined, undefined, { clientMessageId: 'rapid-two', onQueued: queued })
    })
    expect(queued).toHaveBeenCalledTimes(2)
    expect(JSON.parse(localStorage.getItem('shadowchat:outbox:general')!)).toHaveLength(2)
    await waitFor(() => expect(insertSpy).toHaveBeenCalledTimes(2))
    let duplicate: Message | null = null
    await act(async () => { duplicate = await result.current.sendMessage('first', 'text', undefined, undefined, undefined, { clientMessageId: 'rapid-one', onQueued: queued }) })
    expect(duplicate).toBeNull()
    expect(queued).toHaveBeenCalledTimes(2)
    await act(async () => { pending.get('rapid-one')!({ data: { ...makeDbMessage('server-one', '2026-09-30T12:00:00Z'), client_message_id: 'rapid-one' }, error: null }); await first })
    expect(result.current.sending).toBe(true)
    await act(async () => { pending.get('rapid-two')!({ data: { ...makeDbMessage('server-two', '2026-09-30T12:00:01Z'), client_message_id: 'rapid-two' }, error: null }); await second })
    expect(result.current.sending).toBe(false)
    insertSpy.mockRestore()
  })
  it('edits message', async () => {
    const query = createQuery();
    const updateFn = jest.fn(() => query);
    const eqFn = jest.fn(() => query);
    query.update = updateFn;
    query.eq = eqFn;

    const { result } = renderHook(() => useMessages(), { wrapper: MessagesProvider });

    await act(async () => {
      await Promise.resolve()
    })

    workingClient.from.mockClear();
    workingClient.from.mockReturnValueOnce(query as any);

    await act(async () => {
      await result.current.editMessage('m1', 'hi');
    });

    expect(updateFn).toHaveBeenCalledWith(expect.objectContaining({ content: 'hi', edited_at: expect.any(String) }));
    expect(eqFn).toHaveBeenNthCalledWith(1, 'id', 'm1');
    expect(eqFn).toHaveBeenNthCalledWith(2, 'user_id', user.id);
  });

  it('deletes message', async () => {
    const query = createQuery();
    const deleteFn = jest.fn(() => query);
    const eqFn = jest.fn(() => query);
    query.delete = deleteFn;
    query.eq = eqFn;

    const { result } = renderHook(() => useMessages(), { wrapper: MessagesProvider });

    await act(async () => {
      await Promise.resolve()
    })

    workingClient.from.mockClear();
    workingClient.from.mockReturnValueOnce(query as any);

    await act(async () => {
      await result.current.deleteMessage('m1');
    });

    expect(deleteFn).toHaveBeenCalled();
    expect(eqFn).toHaveBeenNthCalledWith(1, 'id', 'm1');
    expect(eqFn).toHaveBeenCalledTimes(1);
    expect(query.select).toHaveBeenCalledWith('id');
    expect(query.maybeSingle).toHaveBeenCalled();
  });

  it('does not treat zero-row message deletes as successful', async () => {
    const query = createQuery({
      maybeSingle: jest.fn().mockResolvedValue({ data: null, error: null }),
    });

    const { result } = renderHook(() => useMessages(), { wrapper: MessagesProvider });

    await act(async () => {
      await Promise.resolve()
    })

    workingClient.from.mockClear();
    workingClient.from.mockReturnValueOnce(query as any);

    await expect(
      act(async () => {
        await result.current.deleteMessage('m1');
      })
    ).rejects.toThrow('Message delete was not confirmed by the server.');
  });

  it('toggles a reaction on a visible row and confirms the addition before push', async () => {
    const row = makeDbMessage('m1', '2026-05-03T12:00:00.000Z')
    const rpcFn = jest.fn().mockResolvedValue({ data: null, error: null })
    workingClient.rpc.mockImplementationOnce(rpcFn)
    workingClient.from
      .mockReturnValueOnce(createThenableQuery({ data: [], error: null }))
      .mockReturnValueOnce(createThenableQuery({ data: [row], error: null }))
      .mockReturnValueOnce(createQuery({ maybeSingle: jest.fn().mockResolvedValue({
        data: { reactions: { '😀': { users: ['user1'], count: 1 } } }, error: null,
      }) }))
    const { result } = renderHook(() => useMessages(), { wrapper: MessagesProvider })
    await waitFor(() => expect(result.current.messages).toHaveLength(1))
    await act(async () => { await result.current.toggleReaction('m1', '😀') })
    expect(rpcFn).toHaveBeenCalledWith('toggle_message_reaction', { message_id: 'm1', emoji: '😀', is_dm: false })
    expect(triggerReactionPushNotification).toHaveBeenCalledWith('m1', '😀', false)
  })

  it('serializes rapid reaction toggles and only sends a push for the addition', async () => {
    const row = makeDbMessage('m1', '2026-05-03T12:00:00.000Z')
    let confirm!: (answer: { error: null }) => void
    workingClient.rpc.mockReturnValueOnce(new Promise(resolve => { confirm = resolve }))
      .mockResolvedValueOnce({ error: null })
    workingClient.from
      .mockReturnValueOnce(createThenableQuery({ data: [], error: null }))
      .mockReturnValueOnce(createThenableQuery({ data: [row], error: null }))
      .mockReturnValueOnce(createQuery({ maybeSingle: jest.fn().mockResolvedValue({
        data: { reactions: { heart: { users: ['user1'], count: 1 } } }, error: null,
      }) }))
    const { result } = renderHook(() => useMessages(), { wrapper: MessagesProvider })
    await waitFor(() => expect(result.current.messages).toHaveLength(1))
    await act(async () => {
      const first = result.current.toggleReaction('m1', 'heart')
      const second = result.current.toggleReaction('m1', 'heart')
      await waitFor(() => expect(workingClient.rpc).toHaveBeenCalledTimes(1))
      confirm({ error: null })
      await Promise.all([first, second])
    })
    expect(workingClient.rpc).toHaveBeenCalledTimes(2)
    expect(result.current.messages[0].reactions.heart).toBeUndefined()
    expect(triggerReactionPushNotification).toHaveBeenCalledTimes(1)
  })

  it('restores pre-optimistic membership when realtime updates before the reaction RPC fails', async () => {
    const emoji = '😀';
    const original = makeDbMessage('m1', '2026-05-03T12:00:00.000Z');
    let updateHandler: ((payload: { new: Partial<Message> }) => void) | undefined;
    const channel: any = {
      on: jest.fn((event: string, filter: { event?: string }, handler: typeof updateHandler) => {
        if (event === 'postgres_changes' && filter?.event === 'UPDATE') {
          updateHandler = handler;
        }
        return channel;
      }),
      subscribe: jest.fn(() => channel),
      send: jest.fn(),
      state: 'joined',
    };
    workingClient.channel.mockReturnValue(channel);

    const pinnedQuery = createThenableQuery({ data: [], error: null });
    const latestQuery = createThenableQuery({ data: [original], error: null });
    workingClient.from
      .mockReturnValueOnce(pinnedQuery as any)
      .mockReturnValueOnce(latestQuery as any);

    const { result } = renderHook(() => useMessages(), { wrapper: MessagesProvider });
    await waitFor(() => expect(result.current.messages).toHaveLength(1));
    await waitFor(() => expect(updateHandler).toBeDefined());

    let settleRpc!: (result: { data: null; error: Error }) => void;
    workingClient.rpc.mockReturnValueOnce(new Promise(resolve => {
      settleRpc = resolve;
    }));

    let reactionResult!: Promise<unknown>;
    act(() => {
      reactionResult = result.current.toggleReaction(original.id, emoji).catch(error => error);
    });

    await waitFor(() => expect(result.current.messages[0].reactions[emoji]?.users).toEqual(['user1']));

    act(() => {
      updateHandler?.({
        new: {
          ...original,
          reactions: { [emoji]: { count: 1, users: ['user2'] } },
        },
      });
    });
    await waitFor(() => expect(result.current.messages[0].reactions[emoji]?.users).toEqual(['user2']));

    let failure: unknown;
    await act(async () => {
      settleRpc({ data: null, error: new Error('reaction failed') });
      failure = await reactionResult;
    });

    expect(failure).toEqual(expect.objectContaining({ message: 'reaction failed' }));
    expect(result.current.messages[0].reactions).toEqual({
      [emoji]: { count: 1, users: ['user2'] },
    });
  });

  it('toggles pin state', async () => {
    const rpcFn = jest.fn().mockResolvedValue({ data: null, error: null });
    workingClient.rpc.mockImplementationOnce(rpcFn);

    const { result } = renderHook(() => useMessages(), { wrapper: MessagesProvider });

    await act(async () => {
      await result.current.togglePin('m1');
    });

    expect(rpcFn).toHaveBeenCalledWith('toggle_message_pin', { message_id: 'm1' });
  });

});

test('private attachment retry retains prepared owner URLs after an insert failure', async () => {
  mockPrivateDelivery.enabled = true;
  const user = { id: 'user1' } as any;
  (useAuth as jest.Mock).mockReturnValue({ user, profile: { id: user.id } });
  (ensureSession as jest.Mock).mockResolvedValue(true);
  workingClient.from.mockImplementation(() => createQuery({ maybeSingle: jest.fn().mockResolvedValue({ data: null, error: null }) }) as any);
  const original = 'https://example.supabase.co/storage/v1/object/public/shadow-pin/owner/source.png';
  const owned = 'https://example.supabase.co/storage/v1/object/public/chat-uploads/user1/forwarded/private-retry/image.png';
  mockPrepareMessageMedia.mockResolvedValue({ content: 'photo', fileUrl: owned, thumbnailUrl: owned });
  const insert = jest.spyOn(messagesModule, 'insertMessage')
    .mockRejectedValueOnce(new Error('network unavailable'))
    .mockResolvedValueOnce({ data: { ...makeDbMessage('saved-private', '2026-10-26T12:00:00Z'), client_message_id: 'private-retry', message_type: 'image', file_url: owned } as any, error: null });
  const hook = renderHook(() => useMessages(), { wrapper: MessagesProvider });
  await act(async () => {
    await expect(hook.result.current.sendMessage('photo', 'image', original, undefined, original, { clientMessageId: 'private-retry' })).rejects.toThrow('network unavailable');
  });
  const saved = JSON.parse(localStorage.getItem('shadowchat:outbox:general')!);
  expect(saved[0]).toMatchObject({ clientMessageId: 'private-retry', fileUrl: owned, thumbnailUrl: owned });
  await act(async () => { await hook.result.current.retryFailedMessage('private-retry'); });
  expect(mockPrepareMessageMedia).toHaveBeenNthCalledWith(2, expect.objectContaining({ fileUrl: owned, thumbnailUrl: owned }));
  expect(insert).toHaveBeenLastCalledWith(expect.objectContaining({ file_url: owned, thumbnail_url: owned }));
  expect(localStorage.getItem('shadowchat:outbox:general')).toBeNull();
  insert.mockRestore();
});

test.each([false,true])('General Broadcast transport is preserved only before private cutover (%s)', async privateMode => {
  mockPrivateRealtime.enabled = privateMode;
  (useAuth as jest.Mock).mockReturnValue({ user: {id:'user1'}, profile: {id:'user1'} });
  (ensureSession as jest.Mock).mockResolvedValue(true);
  let receive: ((payload: any) => void) | undefined;
  const channel: any = {
    on: jest.fn((type: string, filter: any, callback: any) => {
      if(type === 'broadcast' && filter.event === 'new_message') receive = callback;
      return channel;
    }), subscribe: jest.fn(() => channel), send: jest.fn(), state: 'joined',
  };
  workingClient.channel.mockReturnValue(channel);
  const hook = renderHook(() => useMessages(), { wrapper: MessagesProvider });
  await waitFor(() => expect(receive).toBeDefined());
  act(() => receive?.({payload:makeDbMessage('legacy-wire', '2026-10-28T00:00:00Z')}));
  expect(hook.result.current.messages.some(message=>message.id==='legacy-wire')).toBe(!privateMode);
  const insert = jest.spyOn(messagesModule,'insertMessage').mockResolvedValueOnce({data:makeDbMessage('sent-wire','2026-10-28T00:00:01Z') as any,error:null});
  await act(async()=>{await hook.result.current.sendMessage('hello','text',undefined,undefined,undefined,{clientMessageId:'wire-test'});});
  expect(channel.send.mock.calls.length).toBe(privateMode?0:1);
  insert.mockRestore();
});

describe.each([
  ['full', useMessages, MessagesProvider],
  ['streamlined', useStreamlinedMessages, StreamlinedMessagesProvider],
] as const)('%s subscription snapshot gap', (edition, useEditionMessages, EditionProvider) => {
  const user = { id: 'gap-user', username: 'fixture' } as any;
  let statusHandler: (status: string) => Promise<void>;
  let insertHandler: (payload: any) => Promise<void>;
  beforeEach(() => {
    jest.clearAllMocks();
    configureWorkingClient();
    (useAuth as jest.Mock).mockReturnValue({ user, profile: user });
    workingClient.channel.mockImplementation(() => {
      const channel: any = {
        on: jest.fn((event, filter, handler) => {
          if(event === 'postgres_changes' && filter.event === 'INSERT' && filter.table === 'messages') insertHandler=handler;
          return channel;
        }),
        subscribe: jest.fn(handler => { statusHandler=handler;return channel; }),
        state: 'joining', send: jest.fn(),
      };
      return channel;
    });
  });
  const queueWindow = (rows: Message[]) => workingClient.from
    .mockReturnValueOnce(createThenableQuery({data:[],error:null}))
    .mockReturnValueOnce(createThenableQuery({data:[...rows].reverse(),error:null}));

  const queueVisible = (rows: Message[]) => {
    const queries = [];
    for (let i = 0; i < rows.length; i += 40) {
      const query = createThenableQuery({data: rows.slice(i, i + 40), error: null}, {in: jest.fn().mockReturnThis()});
      queries.push(query);
      workingClient.from.mockReturnValueOnce(query);
    }
    return queries;
  };

  if (edition === 'full') {
    it('keeps the joined channel for a refreshed profile and replaces it for a new account', async () => {
      queueWindow([]);
      const view = render(<EditionProvider><span>first render</span></EditionProvider>);
      await waitFor(() => expect(workingClient.channel).toHaveBeenCalledTimes(1));
      const refreshed = {...user, display_name: 'Updated name'};
      (useAuth as jest.Mock).mockReturnValue({user: refreshed, profile: refreshed});
      await act(async () => { view.rerender(<EditionProvider><span>refreshed</span></EditionProvider>); });
      expect(workingClient.channel).toHaveBeenCalledTimes(1);
      (useAuth as jest.Mock).mockReturnValue({user: {...refreshed, id: 'next-member'}});
      await act(async () => { view.rerender(<EditionProvider><span>switched accounts</span></EditionProvider>); });
      expect(workingClient.channel).toHaveBeenCalledTimes(2);
      view.unmount();
    });

    it('retries a failed channel factory and reads the missed insert on join', async () => {
      workingClient.channel.mockImplementationOnce(() => { throw new Error('socket unavailable'); });
      const first = makeDbMessage('first', '2026-10-28T12:00:00Z');
      const missed = makeDbMessage('missed', '2026-10-28T12:01:00Z');
      queueWindow([first]);
      const hook = renderHook(() => useEditionMessages(), {wrapper: EditionProvider});
      await waitFor(() => expect(hook.result.current.recoveryState).toBe('recovering'));
      await waitFor(() => expect(workingClient.channel).toHaveBeenCalledTimes(2));
      queueVisible([first]);
      queueWindow([missed]);
      await act(async () => { await statusHandler('SUBSCRIBED'); });
      expect(hook.result.current.messages.map(message => message.id)).toEqual(['first', 'missed']);
      expect(hook.result.current.recoveryState).toBe('live');
    });

    it('continues from the end of each complete page, including equal timestamps', async () => {
      const first = makeDbMessage('first', '2026-10-28T12:00:00Z');
      const page = makeLatestWindow().map(row => ({...row, created_at: '2026-10-28T12:01:00Z'}));
      const last = makeDbMessage('last', '2026-10-28T12:02:00Z');
      queueWindow([first]);
      const hook = renderHook(() => useEditionMessages(), {wrapper: EditionProvider});
      await waitFor(() => expect(hook.result.current.loading).toBe(false));
      queueVisible([first]);
      // The forward read includes one lookahead row in ascending tuple order.
      workingClient.from.mockReturnValueOnce(createThenableQuery({data: [], error: null}))
        .mockReturnValueOnce(createThenableQuery({data: [...page, last], error: null}));
      const nextQuery = createThenableQuery({data: [last], error: null});
      workingClient.from.mockReturnValueOnce(createThenableQuery({data: [], error: null})).mockReturnValueOnce(nextQuery);
      await act(async () => { await statusHandler('SUBSCRIBED'); });
      expect(nextQuery.or).toHaveBeenCalledWith(expect.stringContaining('id.gt.m39'));
      const ids = hook.result.current.messages.map(message => message.id);
      expect(ids).toEqual(['first', ...page.map(message => message.id), 'last']);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it('recovers a failed protected insert behind a successful live insert', async () => {
      const first = makeDbMessage('first', '2026-10-28T12:00:00Z');
      const missed = makeDbMessage('missed', '2026-10-28T12:01:00Z');
      const later = makeDbMessage('later', '2026-10-28T12:02:00Z');
      queueWindow([first]);
      const hook = renderHook(() => useEditionMessages(), {wrapper: EditionProvider});
      await waitFor(() => expect(hook.result.current.loading).toBe(false));
      queueVisible([first]);
      queueWindow([]);
      await act(async () => { await statusHandler('SUBSCRIBED'); });
      workingClient.from.mockReturnValueOnce(createQuery({maybeSingle: jest.fn().mockResolvedValue({data:null,error:new Error('temporary')})}));
      await act(async () => { await insertHandler({new: missed}); });
      workingClient.from.mockReturnValueOnce(createQuery({maybeSingle: jest.fn().mockResolvedValue({data:later,error:null})}));
      await act(async () => { await insertHandler({new: later}); });
      expect(hook.result.current.messages.map(message => message.id)).toEqual(['first', 'later']);
      queueVisible([first, later]);
      queueWindow([missed, later]);
      await waitFor(() => expect(hook.result.current.messages.map(message => message.id)).toEqual(['first', 'missed', 'later']));
    });
  }

  it('reconciles a committed insert between initial snapshot and join without duplicate live replay', async () => {
    const root=makeDbMessage('gap-root','2026-10-28T12:00:00Z');
    const inserted=makeDbMessage('gap-insert','2026-10-28T12:01:00Z');
    queueWindow([root]);
    const hook=renderHook(()=>useEditionMessages(),{wrapper:EditionProvider});
    await waitFor(()=>expect(hook.result.current.loading).toBe(false));
    expect(hook.result.current.messages.map(m=>m.id)).toEqual([root.id]);
    // Commit is visible to REST, but no INSERT event is delivered before join.
    if (edition === 'full') {
      queueVisible([root]);
      queueWindow([inserted]);
    } else queueWindow([root, inserted]);
    await act(async()=>{await statusHandler('SUBSCRIBED');});
    expect(hook.result.current.messages.map(m=>m.id)).toEqual([root.id,inserted.id]);
    await act(async()=>{await insertHandler({new:{id:inserted.id}});});
    expect(hook.result.current.messages.filter(m=>m.id===inserted.id)).toHaveLength(1);
    hook.unmount();
  });

  it.each(['older','target'] as const)('reconciles joined %s window in place without resetting pagination',async(mode)=>{
    const latest=makeLatestWindow();queueWindow(latest);
    const hook=renderHook(()=>useEditionMessages(),{wrapper:EditionProvider});
    await waitFor(()=>expect(hook.result.current.loading).toBe(false));
    const older=makeDbMessage('older-root','2026-05-03T11:00:00Z');
    if(mode==='older'){
      queueWindow([older]);await act(async()=>{await hook.result.current.loadOlderMessages();});
    }else{
      (fetchGeneralChatMessageWindow as jest.Mock).mockResolvedValueOnce({messages:[older],pinnedMessages:[],hasOlder:true,hasNewer:true,windowMode:'target',targetStatus:'found',anchorStatus:'not_requested',targetThreadId:older.id});
      await act(async()=>{await hook.result.current.ensureMessageWindow(older.id);});
    }
    const before={ids:hook.result.current.messages.map(m=>m.id),mode:hook.result.current.windowMode,hasOlder:hook.result.current.hasOlder,hasNewer:hook.result.current.hasNewer,targetStatus:hook.result.current.targetStatus,anchorStatus:hook.result.current.anchorStatus};
    if (edition === 'full') {
      const visible = queueVisible(hook.result.current.messages);
      queueWindow([makeDbMessage('new-arrival', '2026-10-28T13:00:00Z')]);
      await act(async()=>{await statusHandler('SUBSCRIBED');});
      for (const [index, query] of visible.entries()) {
        expect(query.in).toHaveBeenCalledWith('id', before.ids.slice(index * 40, (index + 1) * 40));
      }
    } else {
      const visible = createThenableQuery({data:hook.result.current.messages,error:null},{in:jest.fn().mockReturnThis()});
      workingClient.from.mockReturnValueOnce(visible);
      await act(async()=>{await statusHandler('SUBSCRIBED');});
      expect(visible.in).toHaveBeenCalledWith('id',before.ids);
    }
    expect({ids:hook.result.current.messages.map(m=>m.id),mode:hook.result.current.windowMode,hasOlder:hook.result.current.hasOlder,hasNewer:hook.result.current.hasNewer,targetStatus:hook.result.current.targetStatus,anchorStatus:hook.result.current.anchorStatus}).toEqual(edition === 'full' ? {...before,hasNewer:true} : before);
    expect(before.mode).toBe(mode);
    hook.unmount();
  });
});
