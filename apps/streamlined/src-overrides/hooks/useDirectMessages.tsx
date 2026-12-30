import { DMDeliveryPending, runDMDelivery } from '../../../../src/lib/dmDelivery';
import { isContentPolicyRejection, normalizeContentPolicyError } from '../../../../src/lib/contentPolicy'
import { prepareMessageMedia } from '../../../../src/lib/privateMediaCopies';
import { PRIVATE_MEDIA_ENABLED } from '../../../../src/lib/privateMediaUrls';
import { beginChatTiming } from '../../../../src/lib/chatPerformance';
/* eslint-disable react-refresh/only-export-components */
import React, {
  useEffect,
  useState,
  useCallback,
  useRef,
  createContext,
  useContext,
} from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import {
  getWorkingClient,
  getRealtimeClient,
  DMConversation,
  DMMessage,
  type ChatMessageType,
  getOrCreateDMConversation,
  markDMMessagesRead,
  markDMMessagesReadThrough,
  fetchDMConversations,
  ensureSession,
  refreshSessionLocked,
  withTimeout,
} from '../lib/supabase';
import { runRealtimeRecovery } from '../../../../src/lib/realtimeRecovery';
import { createRealtimeChannelName } from '../../../../src/lib/realtimeChannelName';
import { triggerDMPushNotification, triggerReactionPushNotification } from '../../../../src/lib/push';
import {
  createClientMessageId,
  findMatchingMessageIndex,
  isClientMessageIdSchemaError,
  isMediaThumbnailSchemaError,
  isReplyToSchemaError,
  markMessageSendFailed,
  mergeRealtimeMessageUpdate,
  upsertMessageIntoState,
} from '../../../../src/lib/optimisticMessages';
import { MESSAGE_FETCH_LIMIT } from '../../../../src/config';
import { useAuth } from './useAuth';
import { useRealtimeRecovery } from '../../../../src/hooks/useRealtimeRecovery';
import { useSoundEffects } from '../../../../src/hooks/useSoundEffects';
import { clearDMNotifications, requestAppBadgeRefresh } from '../../../../src/lib/appBadge';
import { compareMessageKey } from '../../../../src/lib/readCursors';
import {
  createRealtimeSubscriptionManager,
  isRecoverableRealtimeStatus,
} from '../../../../src/lib/realtimeSubscription';
import { embedPublicProfile } from '../../../../supabase/functions/_shared/public-profile';
import { getDMMessageWindow, getDMReadWindow, type DMRetrievedMessage } from '../../../../src/lib/dmConversationRetrieval';

const DM_MESSAGE_WITH_SENDER_SELECT = `
  *,
  ${embedPublicProfile('sender', 'users!sender_id')}
`;
import {
  loadLocalOutboxEntries,
  removeLocalOutboxEntry,
  upsertLocalOutboxEntry,
  type LocalMessageOutboxEntry,
} from '../lib/localMessageOutbox';

interface DirectMessagesContextValue {
  conversations: DMConversation[];
  loading: boolean;
  conversationsError: boolean;
  retryConversations: () => Promise<void>;
  currentConversation: string | null;
  setCurrentConversation: React.Dispatch<React.SetStateAction<string | null>>;
  messages: DMMessage[];
  messagesConversationId: string | null;
  messagesLoading: boolean;
  sending: boolean;
  loadingMore: boolean;
  pageError?: 'older' | 'newer' | 'latest' | null;
  hasMore: boolean;
  hasNewer: boolean;
  startConversation: (username: string) => Promise<string | null>;
  sendMessage: (
    content: string,
    messageType?: ChatMessageType,
    fileUrl?: string,
    replyTo?: string,
    thumbnailUrl?: string | null,
    options?: { clientMessageId?: string; onQueued?: () => void }
  ) => Promise<DMMessage | null>;
  retryFailedMessage: (messageId: string) => Promise<DMMessage | null>;
  discardFailedMessage: (messageId: string) => void;
  editMessage: (messageId: string, content: string) => Promise<void>;
  deleteMessage: (messageId: string) => Promise<void>;
  toggleReaction: (messageId: string, emoji: string) => Promise<void>;
  markAsRead: (conversationId: string, throughMessageId?: string) => Promise<void>;
  loadOlderMessages: () => Promise<void>;
  loadLatestMessages: () => Promise<void>;
  loadMessageWindow: (messageId: string) => Promise<boolean>;
  loadReadWindow: () => Promise<boolean>;
  loadNewerMessages: () => Promise<void>;
  setFollowingLatest: (following: boolean) => void;
}

const DirectMessagesContext = createContext<DirectMessagesContextValue | undefined>(undefined);
const SEND_OPERATION_TIMEOUT_MS = 12000;
const CONVERSATIONS_TIMEOUT_MS = 12000;

const getDMOutboxScope = (conversationId: string) => `dm:${conversationId}`;

const sortDMMessagesByCreatedAt = (items: DMMessage[]) =>
  [...items].sort((a, b) => compareMessageKey(a, b));

const isServerDMCursorMessage = (message: DMMessage) => (
  Boolean(message.id && message.created_at) &&
  !message.optimistic &&
  message.delivery_status !== 'sending' &&
  message.delivery_status !== 'failed'
);

const getOldestServerDMCursor = (items: DMMessage[]) => (
  sortDMMessagesByCreatedAt(items.filter(isServerDMCursorMessage))[0] ?? null
);

const buildOlderDMKeysetFilter = (anchor: Pick<DMMessage, 'created_at' | 'id'>) =>
  `created_at.lt.${anchor.created_at},and(created_at.eq.${anchor.created_at},id.lt.${anchor.id})`;

const mergeDMMessagesByStableKey = (items: DMMessage[]) => sortDMMessagesByCreatedAt(
  items.reduce<DMMessage[]>((acc, message) => upsertMessageIntoState(acc, message), [])
);

type DMRealtimeChange = { revision: number; deleted: boolean; deferredKey?: Pick<DMMessage, 'id' | 'created_at'> };

// A read/target window can resolve after Realtime has already changed its rows.
// Keep those changes only within that window; a historical request still owns
// its upper boundary and must not pull the reader forward to newer messages.
const reconcileDMWindowSnapshot = (
  snapshot: DMMessage[], previous: DMMessage[], changes: Map<string, DMRealtimeChange>,
  snapshotRevision: number, hasOlder: boolean, hasNewer: boolean
) => {
  const ordered = sortDMMessagesByCreatedAt(snapshot);
  const oldest = ordered[0];
  const newest = ordered[ordered.length - 1];
  let merged = [...snapshot, ...previous.filter(message => !isServerDMCursorMessage(message))];
  for (const [id, change] of changes) {
    if (change.revision <= snapshotRevision) continue;
    if (change.deleted) {
      merged = merged.filter(message => message.id !== id);
      continue;
    }
    const current = previous.find(message => message.id === id);
    if (!current) continue;
    const inSnapshot = snapshot.some(message => message.id === id);
    if (!inSnapshot && (
      hasOlder && (!oldest || compareMessageKey(current, oldest) < 0) ||
      hasNewer && (!newest || compareMessageKey(current, newest) > 0)
    )) continue;
    merged = upsertMessageIntoState(merged, current);
  }
  return boundDMMessagesForWindow(merged, 'latest');
};

const hasDeferredDMNewer = (snapshot: DMMessage[], changes: Map<string, DMRealtimeChange>, snapshotRevision: number) => {
  const newest = sortDMMessagesByCreatedAt(snapshot).slice(-1)[0];
  return [...changes.values()].some(change =>
    change.revision > snapshotRevision && !change.deleted && change.deferredKey &&
    !snapshot.some(message => message.id === change.deferredKey?.id) &&
    (!newest || compareMessageKey(change.deferredKey, newest) > 0)
  );
};

export const MAX_DM_SERVER_MESSAGE_WINDOW = 200;

export const boundDMMessagesForWindow = (
  items: DMMessage[],
  retain: 'oldest' | 'latest'
) => {
  const merged = mergeDMMessagesByStableKey(items);
  const localMessages = merged.filter(message => !isServerDMCursorMessage(message));
  const serverMessages = merged.filter(isServerDMCursorMessage);
  const trimmed = serverMessages.length > MAX_DM_SERVER_MESSAGE_WINDOW;
  const boundedServerMessages = retain === 'oldest'
    ? serverMessages.slice(0, MAX_DM_SERVER_MESSAGE_WINDOW)
    : serverMessages.slice(-MAX_DM_SERVER_MESSAGE_WINDOW);

  return {
    messages: mergeDMMessagesByStableKey([...boundedServerMessages, ...localMessages]),
    trimmed,
  };
};

const localOutboxEntryToDMMessage = (
  entry: LocalMessageOutboxEntry,
  conversationId: string,
  user?: Partial<NonNullable<DMMessage['sender']>> | null
) => ({
  id: entry.clientMessageId,
  client_message_id: entry.clientMessageId,
  conversation_id: conversationId,
  sender_id: entry.senderId,
  content: entry.messageType === 'audio' ? '' : entry.content,
  message_type: entry.messageType,
  file_url: entry.fileUrl,
  thumbnail_url: entry.thumbnailUrl ?? null,
  ...(entry.replyTo ? { reply_to: entry.replyTo } : {}),
  ...(entry.messageType === 'audio' ? { audio_url: entry.content } : {}),
  read_at: undefined,
  read_by: [entry.senderId],
  reactions: {},
  created_at: entry.createdAt,
  updated_at: entry.failedAt,
  sender: user,
  optimistic: true,
  delivery_status: entry.deliveryUncertain ? 'sending' : 'failed',
  delivery_uncertain: entry.deliveryUncertain,
} as DMMessage);

type SendDMMessageOptions = {
  clientMessageId?: string;
  onQueued?: () => void;
  createdAt?: string;
  deliveryUncertain?: boolean;
}

type FetchConversationMessagesOptions = {
  silent?: boolean;
}

const retrievedDMToMessage = (message: DMRetrievedMessage): DMMessage => ({
  id: message.id, client_message_id: message.clientMessageId,
  conversation_id: message.conversationId, sender_id: message.senderId,
  content: message.content, message_type: message.messageType,
  file_url: message.fileUrl ?? undefined, thumbnail_url: message.thumbnailUrl,
  thumbnail_path: message.thumbnailPath, audio_url: message.audioUrl ?? undefined,
  audio_duration: message.audioDuration ?? undefined, reply_to: message.replyTo,
  read_at: message.readAt ?? undefined, read_by: message.readBy,
  reactions: message.reactions, edited_at: message.editedAt ?? undefined,
  created_at: message.createdAt, updated_at: message.updatedAt,
  media_width: message.mediaWidth, media_height: message.mediaHeight,
  media_processed_at: message.mediaProcessedAt, sender: message.sender,
} as DMMessage);

function useProvideDirectMessages(): DirectMessagesContextValue {
  const [conversations, setConversations] = useState<DMConversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [conversationsError, setConversationsError] = useState(false);
  const [currentConversation, setCurrentConversation] = useState<string | null>(null);
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const identityRef = useRef(userId);
  identityRef.current = userId;
  const [inboxOwner, setInboxOwner] = useState(userId);
  const previousInboxOwnerRef = useRef(userId);
  const { playMessage } = useSoundEffects();
  const dmMessagesSubscriptionRef = useRef<ReturnType<typeof createRealtimeSubscriptionManager> | null>(null);
  const refreshConversationsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const conversationsRequestRef = useRef(0);
  const activeMessageHandlersRef = useRef<{
    insert: (incoming: Partial<DMMessage>) => void | Promise<void>;
    update: (incoming: Partial<DMMessage>) => void;
    delete: (removed: Partial<DMMessage>) => void;
  }>({
    insert: () => undefined,
    update: () => undefined,
    delete: () => undefined,
  });

  const {
    messages,
    conversationId: messagesConversationId,
    loading: messagesLoading,
    sending,
    sendMessage: sendConversationMessage,
    retryFailedMessage: retryConversationFailedMessage,
    discardFailedMessage,
    editMessage,
    deleteMessage,
    toggleReaction,
    loadingMore,
    pageError,
    hasMore,
    hasNewer,
    loadOlderMessages,
    loadLatestMessages,
    loadMessageWindow,
    loadReadWindow,
    loadNewerMessages,
    setFollowingLatest,
    handleRealtimeInsert,
    handleRealtimeUpdate,
    handleRealtimeDelete,
    refreshVisibleMessages,
  } = useConversationMessages(currentConversation);
  const selectedConversationRef = useRef(currentConversation);
  selectedConversationRef.current = currentConversation;

  activeMessageHandlersRef.current = {
    insert: handleRealtimeInsert,
    update: handleRealtimeUpdate,
    delete: handleRealtimeDelete,
  };

  const refreshConversations = useCallback(async () => {
    const owner = identityRef.current;
    if (!owner) return;
    const request = ++conversationsRequestRef.current;
    try {
      const convs = await withTimeout(fetchDMConversations(), CONVERSATIONS_TIMEOUT_MS, 'Direct message inbox timed out');
      if (request !== conversationsRequestRef.current || owner !== identityRef.current) return;
      setConversations(convs);
      setConversationsError(false);
    } catch {
      // Keep the last known inbox during transient resume/network failures.
      if (request === conversationsRequestRef.current && owner === identityRef.current) setConversationsError(true);
    } finally {
      if (request === conversationsRequestRef.current && owner === identityRef.current) setLoading(false);
    }
  }, []);

  const retryConversations = useCallback(async () => {
    setLoading(true);
    setConversationsError(false);
    await refreshConversations();
  }, [refreshConversations]);

  const refreshConversationsDebounced = useCallback((delay = 250) => {
    if (refreshConversationsTimerRef.current) {
      clearTimeout(refreshConversationsTimerRef.current);
    }

    refreshConversationsTimerRef.current = setTimeout(() => {
      refreshConversationsTimerRef.current = null;
      void refreshConversations();
    }, delay);
  }, [refreshConversations]);

  useEffect(() => {
    return () => {
      conversationsRequestRef.current += 1;
      if (refreshConversationsTimerRef.current) {
        clearTimeout(refreshConversationsTimerRef.current);
      }
    };
  }, []);

  const resetWithFreshClient = useCallback(async () => {
    await refreshConversations();
    await Promise.allSettled([
      refreshVisibleMessages(),
      dmMessagesSubscriptionRef.current?.resubscribe() ?? Promise.resolve(null),
    ]);
  }, [refreshConversations, refreshVisibleMessages]);

  useRealtimeRecovery(() => {
    void resetWithFreshClient();
  });

  // Fetch conversations
  useEffect(() => {
    conversationsRequestRef.current += 1;
    if (previousInboxOwnerRef.current !== userId) {
      previousInboxOwnerRef.current = userId;
      setInboxOwner(userId);
      setConversations([]);
      setCurrentConversation(null);
      setConversationsError(false);
      setLoading(Boolean(userId));
    }
    if (userId) void refreshConversations();
  }, [refreshConversations, userId]);

  useEffect(() => {
    if (typeof window === 'undefined' || !user) return;

    const handlePersonalBlocksChanged = () => {
      void Promise.allSettled([
        refreshConversations(),
        refreshVisibleMessages(),
      ]);
    };

    window.addEventListener('shadowchat:personal-blocks-changed', handlePersonalBlocksChanged);
    return () => {
      window.removeEventListener('shadowchat:personal-blocks-changed', handlePersonalBlocksChanged);
    };
  }, [refreshConversations, refreshVisibleMessages, user]);

  // One inbox-wide channel owns both conversation summaries and the active thread.
  useEffect(() => {
    if (!user) return;

    let disposed = false;
    let latestChannel: RealtimeChannel | null = null;
    const manager = createRealtimeSubscriptionManager({ getFallbackClient: getRealtimeClient });
    dmMessagesSubscriptionRef.current = manager;

    const subscribeToChannel = async () => {
      const realtimeClient =
        (await getWorkingClient().catch(() => getRealtimeClient())) ||
        getRealtimeClient();

      if (!realtimeClient?.channel || typeof realtimeClient.channel !== 'function') {
        throw new Error('Realtime client unavailable');
      }

      const nextChannel = realtimeClient
        .channel(createRealtimeChannelName(`dm_messages:${user.id}`))
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'dm_messages' },
          (payload: any) => {
            const incoming = payload.new as Partial<DMMessage>;
            if (!incoming.id || !incoming.conversation_id || !incoming.sender_id || !incoming.created_at) {
              void refreshConversations();
              return;
            }
            const incomingId = incoming.id;
            const incomingConversationId = incoming.conversation_id;
            const incomingSenderId = incoming.sender_id;
            const incomingCreatedAt = incoming.created_at;
            let missing = false;

            setConversations(prev => {
              const convIndex = prev.findIndex(c => c.id === incomingConversationId);
              if (convIndex < 0) {
                missing = true;
                return prev;
              }

              const updated = [...prev];
              let unread = updated[convIndex].unread_count;
              if (incomingSenderId !== user.id) {
                unread = (unread || 0) + 1;
              }

              updated[convIndex] = {
                ...updated[convIndex],
                last_message_at: incomingCreatedAt,
                last_message: {
                  id: incomingId,
                  conversation_id: incomingConversationId,
                  sender_id: incomingSenderId,
                  client_message_id: incoming.client_message_id,
                  content: incoming.content ?? '',
                  message_type: incoming.message_type ?? 'text',
                  audio_url: incoming.audio_url ?? undefined,
                  file_url: incoming.file_url ?? undefined,
                  thumbnail_url: incoming.thumbnail_url ?? undefined,
                  media_processed_at: incoming.media_processed_at ?? undefined,
                  reply_to: incoming.reply_to ?? undefined,
                  read_at: incoming.read_at,
                  reactions: incoming.reactions ?? {},
                  edited_at: incoming.edited_at,
                  created_at: incomingCreatedAt,
                  updated_at: incoming.updated_at ?? incomingCreatedAt,
                },
                unread_count: unread,
              };
              const [moved] = updated.splice(convIndex, 1);
              updated.unshift(moved);
              return updated;
            });

            if (missing) {
              void refreshConversations();
            } else {
              refreshConversationsDebounced();
            }

            void activeMessageHandlersRef.current.insert(incoming);
            if (incomingSenderId !== user.id) {
              playMessage();
            }
          }
        )
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'dm_messages' },
          (payload: any) => {
            const incoming = payload.new as Partial<DMMessage>;
            setConversations(prev => {
              const convIndex = prev.findIndex(c => c.id === incoming.conversation_id);
              if (convIndex >= 0 && prev[convIndex].last_message?.id === incoming.id) {
                const updated = [...prev];
                updated[convIndex] = {
                  ...updated[convIndex],
                  last_message: {
                    ...updated[convIndex].last_message!,
                    reactions: incoming.reactions ?? updated[convIndex].last_message!.reactions,
                    content: incoming.content ?? updated[convIndex].last_message!.content,
                    read_at: incoming.read_at,
                    edited_at: incoming.edited_at,
                  },
                };
                return updated;
              }
              return prev;
            });

            activeMessageHandlersRef.current.update(incoming);
          }
        )
        .on(
          'postgres_changes',
          { event: 'DELETE', schema: 'public', table: 'dm_messages' },
          (payload: any) => {
            const removed = payload.old as Partial<DMMessage>;
            activeMessageHandlersRef.current.delete(removed);
            void refreshConversations();
          }
        );

      latestChannel = nextChannel;
      nextChannel.subscribe(async (status: string) => {
        if (disposed || latestChannel !== nextChannel) return;

        if (isRecoverableRealtimeStatus(status)) {
          try {
            await runRealtimeRecovery('channel-error');
            await refreshConversations();
          } catch {
            // A scheduled plain resubscribe remains available below.
          }
        }

        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          manager.scheduleResubscribe(status === 'CLOSED' ? 1000 : 1500);
        }
      });

      return { channel: nextChannel, client: realtimeClient };
    };

    manager.setSubscribe(subscribeToChannel);
    void manager.start().catch(() => {
      // Manual refresh and the recovery event repair a transient boot failure.
    });

    return () => {
      disposed = true;
      latestChannel = null;
      manager.clearSubscribe(subscribeToChannel);
      void manager.stop();
      if (dmMessagesSubscriptionRef.current === manager) {
        dmMessagesSubscriptionRef.current = null;
      }
    };
  }, [playMessage, refreshConversations, refreshConversationsDebounced, user]);

  const sendMessage = useCallback(
    async (
      content: string,
      messageType?: ChatMessageType,
      fileUrl?: string,
      replyTo?: string,
      thumbnailUrl?: string | null,
      options: { clientMessageId?: string; onQueued?: () => void } = {}
    ) => {
      const message = await sendConversationMessage(content, messageType, fileUrl, replyTo, thumbnailUrl, options);
      if (message) {
        if (hasNewer && selectedConversationRef.current === currentConversation) {
          await loadLatestMessages();
        }
        refreshConversationsDebounced();
      }
      return message;
    },
    [currentConversation, hasNewer, loadLatestMessages, refreshConversationsDebounced, sendConversationMessage]
  );

  const retryFailedMessage = useCallback(async (messageId: string) => {
    const message = await retryConversationFailedMessage(messageId);
    if (message) {
      refreshConversationsDebounced();
    }
    return message;
  }, [refreshConversationsDebounced, retryConversationFailedMessage]);

  const startConversation = useCallback(async (username: string) => {
    if (!user) return null;

    const workingClient = await getWorkingClient();
    const { data: otherUser, error } = await workingClient
      .from('users')
      .select('id')
      .eq('username', username)
      .maybeSingle();

    if (error) {
      throw error;
    }

    const match = otherUser as { id: string } | null;

    if (!match) {
      throw new Error('User not found');
    }

    const conversationId = await getOrCreateDMConversation(match.id);
    if (conversationId) {
      const convs = await fetchDMConversations();
      setConversations(convs);
      setCurrentConversation(conversationId);
      return conversationId;
    }
    return null;
  }, [user]);

  const markAsRead = useCallback(async (conversationId: string, throughMessageId?: string) => {
    if (!throughMessageId && hasNewer) return;
    let remaining = 0;
    if (throughMessageId) {
      remaining = await markDMMessagesReadThrough(conversationId, throughMessageId);
    } else {
      await markDMMessagesRead(conversationId);
    }
    const readMessageIds = throughMessageId
      ? (() => {
          const target = messages.find(message => message.id === throughMessageId);
          if (!target) return [throughMessageId];
          return messages
            .filter(message => (
              message.conversation_id === conversationId &&
              message.sender_id !== user?.id &&
              compareMessageKey(message, target) <= 0
            ))
            .map(message => message.id);
        })()
      : undefined;
    void clearDMNotifications(
      conversationId,
      readMessageIds?.length === 1 ? readMessageIds[0] : undefined,
      readMessageIds && readMessageIds.length > 1 ? readMessageIds : undefined
    );
    requestAppBadgeRefresh();
    setConversations(prev =>
      prev.map(c =>
        c.id === conversationId ? { ...c, unread_count: remaining } : c
      )
    );
    refreshConversationsDebounced();
  }, [hasNewer, messages, refreshConversationsDebounced, user?.id]);

  return {
    conversations: inboxOwner === userId ? conversations : [],
    loading,
    conversationsError,
    retryConversations,
    currentConversation: inboxOwner === userId ? currentConversation : null,
    setCurrentConversation,
    messages,
    messagesConversationId,
    messagesLoading,
    sending,
    loadingMore,
    pageError,
    hasMore,
    hasNewer,
    startConversation,
    sendMessage,
    retryFailedMessage,
    discardFailedMessage,
    editMessage,
    deleteMessage,
    toggleReaction,
    markAsRead,
    loadOlderMessages,
    loadLatestMessages,
    loadMessageWindow,
    loadReadWindow,
    loadNewerMessages,
    setFollowingLatest,
  };
}

export function useConversationMessages(conversationId: string | null) {
  const { user, profile } = useAuth();
  const sendScopeKey = `${user?.id}:${conversationId}`;
  const [windowState, setWindowState] = useState({ scope: sendScopeKey, messages: [] as DMMessage[], hasMore: true, hasNewer: false });
  // A new account or conversation commits before the fetch effect resets the
  // previous window. Never expose its rows or pagination under a new header.
  const currentWindow = windowState.scope === sendScopeKey;
  const { messages, hasMore, hasNewer } = currentWindow
    ? windowState
    : { messages: [], hasMore: false, hasNewer: false };
  const setMessages = useCallback((action: React.SetStateAction<DMMessage[]>) => {
    setWindowState(previous => {
      const next = typeof action === 'function' ? action(previous.messages) : action;
      return next === previous.messages ? previous : { ...previous, messages: next };
    });
  }, []);
  const setHasMore = useCallback((action: React.SetStateAction<boolean>) => {
    setWindowState(previous => {
      const next = typeof action === 'function' ? action(previous.hasMore) : action;
      return next === previous.hasMore ? previous : { ...previous, hasMore: next };
    });
  }, []);
  const setHasNewerState = useCallback((value: boolean) => {
    setWindowState(previous => value === previous.hasNewer ? previous : { ...previous, hasNewer: value });
  }, []);
  const [loadedConversationId, setLoadedConversationId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pageError, setPageError] = useState<'older' | 'newer' | 'latest' | null>(null);
  const clientResetRef = useRef<() => Promise<void>>();
  const activeConversationIdRef = useRef<string | null>(conversationId);
  activeConversationIdRef.current = conversationId;
  const hasNewerRef = useRef(false);
  const fetchRequestIdRef = useRef(0);
  const pendingIntentsRef = useRef(new Map<string, string>());
  const activeUserIdRef = useRef(user?.id);
  activeUserIdRef.current = user?.id;
  const sendScopeEpochRef = useRef({ key: sendScopeKey, version: 0 });
  if (sendScopeEpochRef.current.key !== sendScopeKey) sendScopeEpochRef.current = { key: sendScopeKey, version: sendScopeEpochRef.current.version + 1 };
  const messageRevisionRef = useRef(0);
  const messageChangesRef = useRef(new Map<string, DMRealtimeChange>());
  const latestMessagesRef = useRef<DMMessage[]>([]);
  const hydrationFetchesRef = useRef<Map<string, Promise<DMMessage | null>>>(new Map());
  const followingLatestRef = useRef(true);

  const updateHasNewer = useCallback((value: boolean) => {
    hasNewerRef.current = value;
    setHasNewerState(value);
  }, [setHasNewerState]);

  useEffect(() => {
    activeConversationIdRef.current = conversationId;
    hydrationFetchesRef.current.clear();
    messageChangesRef.current.clear();
    setSending([...pendingIntentsRef.current.values()].includes(`${user?.id}:${conversationId}`));
  }, [conversationId, user?.id]);

  useEffect(() => {
    latestMessagesRef.current = messages;
  }, [messages]);

  const hydrateLocalOutboxMessages = useCallback(() => {
    if (!user?.id || !conversationId) return;

    const entries = loadLocalOutboxEntries(getDMOutboxScope(conversationId))
      .filter(entry => entry.senderId === user.id);
    if (entries.length === 0) return;

    setMessages(prev => sortDMMessagesByCreatedAt(entries.reduce<DMMessage[]>(
      (acc, entry) => upsertMessageIntoState(acc, localOutboxEntryToDMMessage(entry, conversationId, profile ?? user)),
      prev
    )));
  }, [conversationId, profile, setMessages, user]);

  const insertConversationMessage = useCallback(
    async (
      payload: {
        conversation_id: string;
        sender_id: string;
        client_message_id?: string;
        content: string;
        message_type: ChatMessageType;
        file_url?: string;
        thumbnail_url?: string;
        media_processed_at?: string;
        audio_url?: string;
        reply_to?: string;
      },
      dispatch: () => void
    ) => {
      const workingClient = await getWorkingClient();
      const insert = async (body: typeof payload) => {
        dispatch()
        const { data, error } = await workingClient.from('dm_messages').insert(body).select(DM_MESSAGE_WITH_SENDER_SELECT).single()
        return { data: data as unknown as DMMessage | null, error: error as any }
      }
      let result = await insert(payload)
      if (result.error && isMediaThumbnailSchemaError(result.error)) {
        const { thumbnail_url: _thumbnailUrl, media_processed_at: _processedAt, ...withoutThumbnail } = payload
        result = await insert(withoutThumbnail)
      }
      // Never silently drop the intended parent or the stable retry key.
      if (result.error && payload.reply_to && isReplyToSchemaError(result.error)) {
        throw new Error('Replies are unavailable on this server. Your message was not sent.')
      }
      if (result.error && payload.client_message_id && isClientMessageIdSchemaError(result.error)) {
        throw new Error('This server is missing message retry protection. Please try again after it is updated.')
      }

      if (
        result.error &&
        payload.client_message_id &&
        (result.error.code === '23505' || result.error.status === 409)
      ) {
        result = await workingClient
          .from('dm_messages')
          .select(DM_MESSAGE_WITH_SENDER_SELECT)
          .eq('sender_id', payload.sender_id)
          .eq('conversation_id', payload.conversation_id)
          .eq('client_message_id', payload.client_message_id)
          .maybeSingle();
      }

      return result;
    },
    []
  );

  const fetchConversationMessage = useCallback(async (messageId: string) => {
    if (!conversationId) return null;

    const workingClient = await getWorkingClient();
    const { data, error } = await workingClient
      .from('dm_messages')
      .select(DM_MESSAGE_WITH_SENDER_SELECT)
      .eq('id', messageId)
      .eq('conversation_id', conversationId)
      .maybeSingle();

    if (error || !data) return null;
    return data as unknown as DMMessage;
  }, [conversationId]);

  const hydrateConversationMessage = useCallback((messageId: string) => {
    if (!conversationId) return Promise.resolve(null);

    const existing = hydrationFetchesRef.current.get(messageId);
    if (existing) return existing;

    const request = getWorkingClient()
      .then(workingClient =>
        workingClient
          .from('dm_messages')
          .select(DM_MESSAGE_WITH_SENDER_SELECT)
          .eq('id', messageId)
          .eq('conversation_id', conversationId)
          .maybeSingle()
      )
      .then(({ data, error }) => (error || !data ? null : data as unknown as DMMessage))
      .catch(() => null)
      .finally(() => {
        hydrationFetchesRef.current.delete(messageId);
      });

    hydrationFetchesRef.current.set(messageId, request);
    return request;
  }, [conversationId]);

  const loadLatestMessages = useCallback(async () => {
    await clientResetRef.current?.();
  }, []);

  const refreshVisibleMessages = useCallback(async () => {
    if (hasNewerRef.current || !followingLatestRef.current) {
      const scope = activeConversationIdRef.current;
      const ids = latestMessagesRef.current.filter(isServerDMCursorMessage).map(message => message.id);
      if (!scope || ids.length === 0) return;
      const finishReconnectTiming = beginChatTiming('reconnect', 'dm');
      const snapshotRevision = messageRevisionRef.current;
      const client = await getWorkingClient();
      const { data, error } = await client.from('dm_messages').select(DM_MESSAGE_WITH_SENDER_SELECT)
        .eq('conversation_id', scope).in('id', ids).order('created_at', { ascending: true }).order('id', { ascending: true });
      if (error || activeConversationIdRef.current !== scope) return;
      setMessages(previous => mergeDMMessagesByStableKey([
        ...((data ?? []) as unknown as DMMessage[]).filter(message => (messageChangesRef.current.get(message.id)?.revision ?? 0) <= snapshotRevision),
        ...previous.filter(message => !ids.includes(message.id) || (messageChangesRef.current.get(message.id)?.revision ?? 0) > snapshotRevision),
      ]));
      finishReconnectTiming();
      return;
    }
    await clientResetRef.current?.();
  }, [setMessages]);

  const setFollowingLatest = useCallback((following: boolean) => { followingLatestRef.current = following; }, []);

  // Fetch messages for conversation
  useEffect(() => {
    setPageError(null);
    setLoadingMore(false);
    setWindowState({ scope: sendScopeKey, messages: [], hasMore: true, hasNewer: false });
    hasNewerRef.current = false;
    setLoadedConversationId(null);
    if (!conversationId || !user?.id) {
      fetchRequestIdRef.current += 1;
      clientResetRef.current = undefined;
      setLoading(false);
      return;
    }

    let disposed = false;

    const fetchMessages = async (options: FetchConversationMessagesOptions = {}) => {
      const snapshotRevision = messageRevisionRef.current;
      const requestId = fetchRequestIdRef.current + 1;
      fetchRequestIdRef.current = requestId;
      setLoadingMore(false);
      setPageError(null);
      if (!options.silent) {
        setLoadedConversationId(null);
        setLoading(true);
      }

      try {
        const workingClient = await getWorkingClient();
        const { data, error } = await workingClient
          .from('dm_messages')
          .select(DM_MESSAGE_WITH_SENDER_SELECT)
          .eq('conversation_id', conversationId)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(MESSAGE_FETCH_LIMIT);

        if (disposed || requestId !== fetchRequestIdRef.current) {
          return;
        }

        if (error) {
          if (!options.silent) {
            setMessages(prev => prev.filter(
              message => message.optimistic || message.delivery_status === 'sending' || message.delivery_status === 'failed'
            ));
            setHasMore(false);
          }
        } else {
          const fetchedMessages = ((data || []) as unknown as DMMessage[]).reverse()
          setHasMore((data?.length || 0) === MESSAGE_FETCH_LIMIT);
          updateHasNewer(false);
          setMessages(prev => {
            const pendingLocalMessages = prev.filter(
              message => message.optimistic || message.delivery_status === 'sending' || message.delivery_status === 'failed'
            );
            let mergedMessages = fetchedMessages.reduce<DMMessage[]>(
              (acc, message) => upsertMessageIntoState(acc, { ...message, optimistic: false, delivery_status: 'sent' }),
              pendingLocalMessages
            );
            for (const [id, change] of messageChangesRef.current) {
              if (change.revision <= snapshotRevision) continue;
              if (change.deleted) mergedMessages = mergedMessages.filter(message => message.id !== id);
              else {
                const current = prev.find(message => message.id === id);
                if (current) mergedMessages = upsertMessageIntoState(mergedMessages, current);
              }
            }
            return boundDMMessagesForWindow(mergedMessages, 'latest').messages;
          });
        }
      } catch {
        if (!disposed && requestId === fetchRequestIdRef.current) {
          setPageError('latest');
          if (!options.silent) {
            setMessages(prev => prev.filter(
              message => message.optimistic || message.delivery_status === 'sending' || message.delivery_status === 'failed'
            ));
            setHasMore(false);
          }
        }
      } finally {
        if (!disposed && requestId === fetchRequestIdRef.current) {
          setLoadedConversationId(conversationId);
          setLoading(false);
        }
      }
    };

    const resetWithFreshClient = async () => {
      if (!conversationId || disposed) return;
      await fetchMessages({ silent: true });
    };

    clientResetRef.current = resetWithFreshClient;
    void fetchMessages();

    return () => {
      disposed = true;
      fetchRequestIdRef.current += 1;
      if (clientResetRef.current === resetWithFreshClient) {
        clientResetRef.current = undefined;
      }
    };
  }, [conversationId, sendScopeKey, setHasMore, setMessages, updateHasNewer, user?.id]);

  useEffect(() => {
    hydrateLocalOutboxMessages();
  }, [hydrateLocalOutboxMessages]);

  const loadOlderMessages = useCallback(async () => {
    if (loadingMore || !hasMore || !conversationId) return;
    const oldest = getOldestServerDMCursor(messages);
    if (!oldest) return;
    const requestId = fetchRequestIdRef.current;
    setPageError(null);
    setLoadingMore(true);
    try {
      const workingClient = await getWorkingClient();
      const { data, error } = await workingClient
        .from('dm_messages')
        .select(DM_MESSAGE_WITH_SENDER_SELECT)
        .eq('conversation_id', conversationId)
        .or(buildOlderDMKeysetFilter(oldest))
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(MESSAGE_FETCH_LIMIT);

      if (error) throw error;

      if (activeConversationIdRef.current !== conversationId || requestId !== fetchRequestIdRef.current) {
        return;
      }

      if (data && data.length > 0) {
        const newMessages = (data as unknown as DMMessage[]).reverse();
        const boundedWindow = boundDMMessagesForWindow(
          [...newMessages, ...latestMessagesRef.current],
          'oldest'
        );
        setMessages(boundedWindow.messages);
        if (boundedWindow.trimmed) {
          updateHasNewer(true);
        }
        setHasMore(data.length === MESSAGE_FETCH_LIMIT);
      } else {
        setHasMore(false);
      }
    } catch {
      if (activeConversationIdRef.current === conversationId && requestId === fetchRequestIdRef.current) setPageError('older');
    } finally {
      if (activeConversationIdRef.current === conversationId && requestId === fetchRequestIdRef.current) setLoadingMore(false);
    }
  }, [loadingMore, hasMore, conversationId, messages, setMessages, setHasMore, updateHasNewer]);

  const handleRealtimeInsert = useCallback(async (incoming: Partial<DMMessage>) => {
    const activeConversationId = activeConversationIdRef.current;
    if (!activeConversationId || incoming.conversation_id !== activeConversationId || !incoming.id) return;

    const alreadyHydrated = latestMessagesRef.current.some(message =>
      message.id === incoming.id && !message.optimistic && Boolean(message.sender)
    );
    if (alreadyHydrated) return;

    const message = await hydrateConversationMessage(incoming.id);
    if (!message || activeConversationIdRef.current !== incoming.conversation_id) return;
    const exists = findMatchingMessageIndex(latestMessagesRef.current, message) >= 0;
    if (hasNewerRef.current && !exists) {
      messageChangesRef.current.set(message.id, { revision: ++messageRevisionRef.current, deleted: false, deferredKey: { id: message.id, created_at: message.created_at } });
      return;
    }
    const newest = latestMessagesRef.current.filter(isServerDMCursorMessage).slice(-1)[0];
    if (!followingLatestRef.current && !exists && (!newest || compareMessageKey(message, newest) > 0)) {
      messageChangesRef.current.set(message.id, { revision: ++messageRevisionRef.current, deleted: false, deferredKey: { id: message.id, created_at: message.created_at } });
      updateHasNewer(true);
      return;
    }

    messageChangesRef.current.set(message.id, { revision: ++messageRevisionRef.current, deleted: false });

    setMessages(prev => boundDMMessagesForWindow([
      ...prev,
      {
        ...message,
        optimistic: false,
        delivery_status: 'sent',
      },
    ], 'latest').messages);
  }, [hydrateConversationMessage, setMessages, updateHasNewer]);

  const handleRealtimeUpdate = useCallback((incoming: Partial<DMMessage>) => {
    if (
      !incoming.id ||
      !incoming.conversation_id ||
      activeConversationIdRef.current !== incoming.conversation_id
    ) return;
    messageChangesRef.current.set(incoming.id, { ...messageChangesRef.current.get(incoming.id), revision: ++messageRevisionRef.current, deleted: false });

    setMessages(prev => {
      const existing = prev.find(message => message.id === incoming.id);
      if (!existing) return prev;

      const merged = mergeRealtimeMessageUpdate(existing, incoming, { sender: existing.sender });
      return merged ? upsertMessageIntoState(prev, merged) : prev;
    });
  }, [setMessages]);

  const handleRealtimeDelete = useCallback((removed: Partial<DMMessage>) => {
    if (!removed.id) return;
    messageChangesRef.current.set(removed.id, { revision: ++messageRevisionRef.current, deleted: true });

    setMessages(prev => prev.filter(message => message.id !== removed.id));
  }, [setMessages]);

  const loadMessageWindow = useCallback(async (messageId: string) => {
    if (!conversationId) return false;
    const requestedConversationId = conversationId;
    const snapshotRevision = messageRevisionRef.current;
    const requestId = ++fetchRequestIdRef.current;
    setPageError(null);
    setLoadingMore(true);
    try {
      const result = await getDMMessageWindow(requestedConversationId, messageId, { limit: 60 });
      if (
        requestId !== fetchRequestIdRef.current ||
        result.targetStatus !== 'resolved' ||
        activeConversationIdRef.current !== requestedConversationId
      ) {
        return false;
      }

      const windowMessages = result.messages.map(message => ({
        id: message.id,
        client_message_id: message.clientMessageId,
        conversation_id: message.conversationId,
        sender_id: message.senderId,
        content: message.content,
        message_type: message.messageType,
        file_url: message.fileUrl ?? undefined,
        thumbnail_url: message.thumbnailUrl,
        thumbnail_path: message.thumbnailPath,
        audio_url: message.audioUrl ?? undefined,
        audio_duration: message.audioDuration ?? undefined,
        reply_to: message.replyTo,
        read_at: message.readAt ?? undefined,
        read_by: message.readBy,
        reactions: message.reactions,
        edited_at: message.editedAt ?? undefined,
        created_at: message.createdAt,
        updated_at: message.updatedAt,
        media_width: message.mediaWidth,
        media_height: message.mediaHeight,
        media_processed_at: message.mediaProcessedAt,
        sender: message.sender,
      } as DMMessage));

      const changes = new Map(messageChangesRef.current);
      const nextHasNewer = result.hasNewer || hasDeferredDMNewer(windowMessages, changes, snapshotRevision);
      // Match the event callback guard synchronously, outside React's replayable
      // updater; the same value commits with messages/pagination atomically.
      hasNewerRef.current = nextHasNewer;
      setWindowState(previous => {
        const reconciled = reconcileDMWindowSnapshot(
          windowMessages, previous.messages, changes, snapshotRevision, result.hasOlder, result.hasNewer
        );
        return { ...previous, messages: reconciled.messages, hasMore: result.hasOlder || reconciled.trimmed, hasNewer: nextHasNewer };
      });
      setLoadedConversationId(requestedConversationId);
      return true;
    } finally {
      if (activeConversationIdRef.current === conversationId && requestId === fetchRequestIdRef.current) setLoadingMore(false);
    }
  }, [conversationId]);

  const loadReadWindow = useCallback(async () => {
    if (!conversationId) return false;
    const scope = conversationId;
    const snapshotRevision = messageRevisionRef.current;
    const requestId = ++fetchRequestIdRef.current;
    setPageError(null);
    setLoadingMore(true);
    try {
      const result = await getDMReadWindow(scope, { readAnchor: true, limit: 60 });
      if (activeConversationIdRef.current !== scope || fetchRequestIdRef.current !== requestId) return false;
      const snapshot = result.messages.map(retrievedDMToMessage);
      const changes = new Map(messageChangesRef.current);
      const nextHasNewer = result.hasNewer || hasDeferredDMNewer(snapshot, changes, snapshotRevision);
      hasNewerRef.current = nextHasNewer;
      setWindowState(previous => {
        const reconciled = reconcileDMWindowSnapshot(
          snapshot, previous.messages, changes, snapshotRevision, result.hasOlder, result.hasNewer
        );
        return { ...previous, messages: reconciled.messages, hasMore: result.hasOlder || reconciled.trimmed, hasNewer: nextHasNewer };
      });
      setLoadedConversationId(scope);
      return true;
    } finally {
      if (activeConversationIdRef.current === scope && fetchRequestIdRef.current === requestId) setLoadingMore(false);
    }
  }, [conversationId]);

  const loadNewerMessages = useCallback(async () => {
    if (!conversationId || loadingMore || !hasNewerRef.current) return;
    const scope = conversationId;
    const newest = latestMessagesRef.current.filter(isServerDMCursorMessage).slice(-1)[0];
    if (!newest) return;
    const requestId = fetchRequestIdRef.current;
    setPageError(null);
    setLoadingMore(true);
    try {
      const result = await getDMReadWindow(scope, { after: { createdAt: newest.created_at, id: newest.id }, readAnchor: false, limit: 60 });
      if (activeConversationIdRef.current !== scope || requestId !== fetchRequestIdRef.current) return;
      setMessages(previous => boundDMMessagesForWindow([...previous, ...result.messages.map(retrievedDMToMessage)], 'latest').messages);
      updateHasNewer(result.hasNewer);
      setHasMore(previous => previous || result.hasOlder);
    } catch {
      if (activeConversationIdRef.current === scope && requestId === fetchRequestIdRef.current) setPageError('newer');
    } finally {
      if (activeConversationIdRef.current === scope && requestId === fetchRequestIdRef.current) setLoadingMore(false);
    }
  }, [conversationId, loadingMore, setHasMore, setMessages, updateHasNewer]);

  const sendMessage = useCallback(
    async (
      content: string,
      messageType: ChatMessageType = 'text',
      fileUrl?: string,
      replyTo?: string,
      thumbnailUrl?: string | null,
      options: SendDMMessageOptions = {}
    ): Promise<DMMessage | null> => {

      const trimmedContent = content.trim();
      const requiresContent = messageType !== 'audio' && messageType !== 'image' && messageType !== 'video' && messageType !== 'file';
      if (!user || !conversationId || (requiresContent && !trimmedContent)) return null;

      const finishSendTiming = beginChatTiming('send-ack', 'dm');
      const finishOptimisticTiming = beginChatTiming('optimistic-insert', 'dm');
      const clientMessageId = options.clientMessageId || createClientMessageId();
      const intentKey = `${user.id}:${clientMessageId}`;
      const intentScope = `${user.id}:${conversationId}`;
      const sendScopeEpoch = sendScopeEpochRef.current.version;
      if (pendingIntentsRef.current.has(intentKey)) return null;
      const createdAt = options.createdAt || new Date().toISOString();
      let preparedMedia = { content: trimmedContent, fileUrl, thumbnailUrl };
      const optimisticMessage = {
        id: clientMessageId,
        client_message_id: clientMessageId,
        conversation_id: conversationId,
        sender_id: user.id,
        content: messageType === 'audio' ? '' : trimmedContent,
        message_type: messageType,
        file_url: fileUrl,
        ...(thumbnailUrl ? { thumbnail_url: thumbnailUrl, media_processed_at: createdAt } : {}),
        ...(replyTo ? { reply_to: replyTo } : {}),
        ...(messageType === 'audio' ? { audio_url: trimmedContent } : {}),
        read_at: undefined,
        read_by: [user.id],
        reactions: {},
        created_at: createdAt,
        updated_at: createdAt,
        sender: profile ?? user,
        optimistic: true,
        delivery_status: 'sending',
        delivery_uncertain: false,
      } as DMMessage;
      upsertLocalOutboxEntry(getDMOutboxScope(conversationId), {
        id: clientMessageId, clientMessageId, senderId: user.id, content: trimmedContent,
        messageType, fileUrl, thumbnailUrl, replyTo, createdAt, failedAt: createdAt, deliveryUncertain: options.deliveryUncertain,
      }, { requirePersistence: true });
      pendingIntentsRef.current.set(intentKey, intentScope);
      setSending(true);

      setMessages(prev => upsertMessageIntoState(prev, optimisticMessage));
      finishOptimisticTiming();
      options.onQueued?.();

      try {
        return await runDMDelivery(SEND_OPERATION_TIMEOUT_MS, async (check, dispatch) => {
            const sessionValid = await ensureSession();
            check();
            if (!sessionValid) {
              throw new Error('Authentication session is invalid or expired. Please refresh the page and try again.');
            }

            if (activeUserIdRef.current !== user.id) throw new Error('The account changed while sending this message.');
            const client = await getWorkingClient();
            const lookup = await client.from('dm_messages').select(DM_MESSAGE_WITH_SENDER_SELECT)
              .eq('sender_id', user.id).eq('conversation_id', conversationId)
              .eq('client_message_id', clientMessageId).maybeSingle();
            if (lookup.error) throw lookup.error;
            const existing = lookup.data as unknown as DMMessage | null;
            check();
            const media = !existing && PRIVATE_MEDIA_ENABLED
              ? await prepareMessageMedia({ senderId: user.id, clientMessageId, messageType, content: trimmedContent, fileUrl, thumbnailUrl })
              : { content: trimmedContent, fileUrl, thumbnailUrl };
            if (activeUserIdRef.current !== user.id) throw new Error('The account changed while preparing this attachment.');
            check();
            preparedMedia = { content: media.content, fileUrl: media.fileUrl, thumbnailUrl: media.thumbnailUrl };
            upsertLocalOutboxEntry(getDMOutboxScope(conversationId), {
              id: clientMessageId, clientMessageId, senderId: user.id, messageType, replyTo,
              ...media, createdAt, failedAt: createdAt, deliveryUncertain: options.deliveryUncertain,
            }, { requirePersistence: true });
            const insertPayload = {
              conversation_id: conversationId,
              sender_id: user.id,
              client_message_id: clientMessageId,
              content: messageType === 'audio' ? '' : media.content,
              message_type: messageType,
              file_url: media.fileUrl,
              ...(media.thumbnailUrl ? { thumbnail_url: media.thumbnailUrl, media_processed_at: new Date().toISOString() } : {}),
              ...(replyTo ? { reply_to: replyTo } : {}),
              ...(messageType === 'audio' ? { audio_url: media.content } : {}),
            };

            const { data, error } = existing ? { data: existing, error: null } : await insertConversationMessage(insertPayload, dispatch);

            let finalData = data as unknown;
            let finalError = error as any;
            if (finalError) {
              if (finalError.status === 401 || /jwt|token|expired/i.test(finalError.message ?? '')) {
                const forcedSessionValid = await ensureSession(true);
                if (forcedSessionValid) {
                  const retry = await insertConversationMessage(insertPayload, dispatch);
                  finalData = retry.data as unknown;
                  finalError = retry.error;
                } else {
                  const { error: refreshError } = await refreshSessionLocked();
                  if (!refreshError) {
                    const retry = await insertConversationMessage(insertPayload, dispatch);
                    finalData = retry.data as unknown;
                    finalError = retry.error;
                  }
                }
              }
              if (finalError) throw finalError;
            }

            if (finalData) {
              removeLocalOutboxEntry(getDMOutboxScope(conversationId), clientMessageId, user.id);
              finishSendTiming();
              const message = {
                ...(finalData as DMMessage),
                optimistic: false,
                delivery_status: 'sent',
                delivery_uncertain: false,
              } as DMMessage;
              if (activeConversationIdRef.current === conversationId && sendScopeEpochRef.current.version === sendScopeEpoch) {
                messageChangesRef.current.set(message.id, { revision: ++messageRevisionRef.current, deleted: false });
                setMessages(prev => upsertMessageIntoState(prev, message));
              }
              if (message.id && !existing) {
                triggerDMPushNotification(message.id).catch(() => {
                  // Push delivery should not block the DM send path.
                });
              }
              return message;
            }
            throw new Error('Missing receipt for this message.');
          }, () => activeUserIdRef.current === user.id, () => {
            upsertLocalOutboxEntry(getDMOutboxScope(conversationId), {
              id: clientMessageId, clientMessageId, senderId: user.id, messageType, replyTo,
              ...preparedMedia, createdAt, failedAt: createdAt, deliveryUncertain: true,
            }, { requirePersistence: true });
          });
      } catch (error) {
        const sendError = normalizeContentPolicyError(error);
        const checking = (error instanceof DMDeliveryPending || !!options.deliveryUncertain) && !isContentPolicyRejection(sendError);
        const stillVisible = () => activeConversationIdRef.current === conversationId && sendScopeEpochRef.current.version === sendScopeEpoch;
        if (activeUserIdRef.current !== user.id) return null;
        const known = latestMessagesRef.current.find(row => row.sender_id === user.id && row.client_message_id === clientMessageId && !row.optimistic && row.delivery_status !== 'failed');
        if (known) {
          removeLocalOutboxEntry(getDMOutboxScope(conversationId), clientMessageId, user.id);
          return known;
        }
        upsertLocalOutboxEntry(getDMOutboxScope(conversationId), {
          deliveryUncertain: checking,
          id: clientMessageId,
          clientMessageId,
          senderId: user.id,
          ...preparedMedia,
          messageType,
          replyTo,
          createdAt,
          failedAt: new Date().toISOString(),
        });
        if (checking) {
          const pending: DMMessage = { ...optimisticMessage, delivery_uncertain: true };
          if (stillVisible()) setMessages(prev => prev.map(row =>
            row.optimistic && row.sender_id === user.id && row.client_message_id === clientMessageId ? pending : row));
          // A late insert response, this lookup or realtime can all confirm the
          // same stable client ID. Never downgrade a confirmed row to pending.
          void (async () => {
            const client = await getWorkingClient();
            if (activeUserIdRef.current !== user.id) return;
            const { data, error: readError } = await client.from('dm_messages').select(DM_MESSAGE_WITH_SENDER_SELECT)
              .eq('sender_id', user.id).eq('conversation_id', conversationId)
              .eq('client_message_id', clientMessageId).maybeSingle();
            if (!data || readError || activeUserIdRef.current !== user.id) return;
            const found = data as unknown as DMMessage;
            removeLocalOutboxEntry(getDMOutboxScope(conversationId), clientMessageId, user.id);
            if (stillVisible()) setMessages(prev => upsertMessageIntoState(prev, {
              ...found, delivery_status: 'sent', optimistic: false, delivery_uncertain: false,
            }));
          })().catch(() => { /* The outbox retains the original ID until recovery. */ });
          return pending;
        }
        if (stillVisible()) setMessages(prev => markMessageSendFailed(prev, clientMessageId));
        if (!isContentPolicyRejection(sendError)) await runRealtimeRecovery('send-error').catch(() => undefined);
        if (sendError instanceof Error) {
          (sendError as Error & { optimisticMessageId?: string }).optimisticMessageId = clientMessageId;
          throw sendError;
        }
        const wrappedError = new Error('Failed to send message') as Error & { optimisticMessageId?: string };
        wrappedError.optimisticMessageId = clientMessageId;
        throw wrappedError;
      } finally {
        pendingIntentsRef.current.delete(intentKey);
        setSending([...pendingIntentsRef.current.values()].includes(`${activeUserIdRef.current}:${activeConversationIdRef.current}`));
      }
    }, [user, conversationId, profile, setMessages, insertConversationMessage]);

  const retryFailedMessage = useCallback(async (messageId: string) => {
    const failedMessage = latestMessagesRef.current.find(message =>
      (message.id === messageId || message.client_message_id === messageId) &&
      (message.delivery_status === 'failed' || (message.optimistic && message.delivery_uncertain))
    );

    if (!failedMessage) return null;

    const clientMessageId = failedMessage.client_message_id || failedMessage.id;
    const preparedEntry = PRIVATE_MEDIA_ENABLED && conversationId
      ? loadLocalOutboxEntries(getDMOutboxScope(conversationId)).find(entry => entry.senderId === activeUserIdRef.current && entry.clientMessageId === clientMessageId)
      : undefined;
    const retryContent = preparedEntry ? preparedEntry.content : failedMessage.message_type === 'audio'
      ? failedMessage.audio_url || failedMessage.content
      : failedMessage.content;

    return sendMessage(
      retryContent,
      failedMessage.message_type,
      preparedEntry ? preparedEntry.fileUrl : failedMessage.file_url,
      failedMessage.reply_to ?? undefined,
      preparedEntry ? preparedEntry.thumbnailUrl : failedMessage.thumbnail_url,
      {
        clientMessageId,
        deliveryUncertain: failedMessage.delivery_uncertain,
        createdAt: failedMessage.created_at,
      }
    );
  }, [sendMessage, conversationId]);

  const discardFailedMessage = useCallback((messageId: string) => {
    if (!conversationId) return;

    const row = latestMessagesRef.current.find(message => message.id === messageId || message.client_message_id === messageId);
    if (!row?.optimistic || row.delivery_uncertain || row.sender_id !== activeUserIdRef.current) return;
    removeLocalOutboxEntry(getDMOutboxScope(conversationId), messageId, row.sender_id);
    setMessages(prev => prev.filter(message => (
      message.id !== messageId &&
      message.client_message_id !== messageId
    )));
  }, [conversationId, setMessages]);

  const editMessage = useCallback(async (messageId: string, content: string) => {
    if (!user || !conversationId || !content.trim()) return;

    const workingClient = await getWorkingClient();
    const editedAt = new Date().toISOString();
    const { error } = await workingClient
      .from('dm_messages')
      .update({ content: content.trim(), edited_at: editedAt })
      .eq('id', messageId)
      .eq('conversation_id', conversationId)
      .eq('sender_id', user.id);

    if (error) throw normalizeContentPolicyError(error);

    setMessages(prev => prev.map(message => (
      message.id === messageId
        ? { ...message, content: content.trim(), edited_at: editedAt }
        : message
    )));
  }, [conversationId, setMessages, user]);

  const deleteMessage = useCallback(async (messageId: string) => {
    if (!user || !conversationId) return;

    const workingClient = await getWorkingClient();
    const { error } = await workingClient
      .from('dm_messages')
      .delete()
      .eq('id', messageId)
      .eq('conversation_id', conversationId)
      .eq('sender_id', user.id);

    if (error) throw error;

    setMessages(prev => prev.filter(message => message.id !== messageId));
  }, [conversationId, setMessages, user]);

  const toggleReaction = useCallback(async (messageId: string, emoji: string) => {
    if (!user || !conversationId) return;

    const previousMembership = Boolean(
      latestMessagesRef.current
        .find(message => message.id === messageId)
        ?.reactions?.[emoji]?.users.includes(user.id)
    );

    const workingClient = await getWorkingClient();
    const { error } = await workingClient.rpc('toggle_message_reaction', {
      message_id: messageId,
      emoji,
      is_dm: true,
    });

    if (error) throw error;

    if (!previousMembership) {
      void Promise.resolve(triggerReactionPushNotification(messageId, emoji, true)).catch(() => {
        // The reaction is authoritative even when optional push delivery fails.
      });
    }

    const message = await fetchConversationMessage(messageId);
    if (message && activeConversationIdRef.current === conversationId) {
      setMessages(prev => prev.map(existing => existing.id === message.id ? message : existing));
    }
  }, [conversationId, fetchConversationMessage, setMessages, user]);

  return {
    messages,
    conversationId: currentWindow ? loadedConversationId : null,
    loading: currentWindow ? loading : Boolean(user?.id && conversationId),
    sending: currentWindow && sending,
    loadingMore: currentWindow && loadingMore,
    pageError: currentWindow ? pageError : null,
    hasMore,
    hasNewer,
    sendMessage,
    retryFailedMessage,
    discardFailedMessage,
    editMessage,
    deleteMessage,
    toggleReaction,
    loadOlderMessages,
    loadLatestMessages,
    loadMessageWindow,
    loadReadWindow,
    loadNewerMessages,
    setFollowingLatest,
    handleRealtimeInsert,
    handleRealtimeUpdate,
    handleRealtimeDelete,
    refreshVisibleMessages,
  };
}

export function DirectMessagesProvider({ children }: { children: React.ReactNode }) {
  const value = useProvideDirectMessages();
  return (
    <DirectMessagesContext.Provider value={value}>
      {children}
    </DirectMessagesContext.Provider>
  );
}

export function useDirectMessages() {
  const context = useContext(DirectMessagesContext);
  if (!context) {
    throw new Error('useDirectMessages must be used within a DirectMessagesProvider');
  }
  return context;
}
