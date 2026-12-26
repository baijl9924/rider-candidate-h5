import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, contractApi } from '../api/client';
import {
  CONSENT_VERSION,
  type AgentProgress,
  type BookingDTO,
  type CandidateContractDTO,
  type ChatMessage,
  type ConsentWithdrawResponse,
  type HandoffDTO,
  type StationDTO,
} from '../api/types';
import type { PlatformAdapter } from '../platform/types';
import { webPlatformAdapter } from '../platform/webAdapter';

export type AppRoute = 'consent' | 'chat' | 'booking' | 'privacy';

const STORAGE_KEY = 'rider_h5_session_v1';

export interface PersistedSession {
  sessionId: string;
  candidateId: string;
  sessionToken: string;
  cityId: string;
  sourceChannel: string;
  consentVersion: string;
  consentAt: string;
  sessionState: string;
  progress: AgentProgress;
  candidate: CandidateContractDTO | null;
  messages: ChatMessage[];
  activeBooking: BookingDTO | null;
  handoff: HandoffDTO | null;
  pendingOutbox: string[];
}

export interface SessionContextValue {
  platform: PlatformAdapter;
  route: AppRoute;
  navigate: (next: AppRoute) => void;
  sourceChannel: string;
  cityId: string;
  setCityId: (city: string) => void;
  session: PersistedSession | null;
  isOnline: boolean;
  isReconnecting: boolean;
  lastSyncAt: string | null;
  isSending: boolean;
  errorBanner: string | null;
  clearError: () => void;
  deletionReceipt: ConsentWithdrawResponse | null;
  clearDeletionReceipt: () => void;
  startSessionWithConsent: (opts?: { cityId?: string; sourceChannel?: string }) => Promise<void>;
  sendMessage: (text: string) => Promise<void>;
  triggerHandoff: (reason?: string) => Promise<HandoffDTO | null>;
  bookSlot: (station: StationDTO, slotStart: string) => Promise<BookingDTO | null>;
  rescheduleBooking: (stationId: string, slotStart: string) => Promise<BookingDTO | null>;
  cancelBooking: () => Promise<BookingDTO | null>;
  refreshSessionFromServer: () => Promise<boolean>;
  updateCandidateLocal: (candidate: CandidateContractDTO) => void;
  withdrawConsentAndPurge: (reason: string) => Promise<ConsentWithdrawResponse>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

function parseInitialParams(): { sourceChannel: string; cityId: string; initialRoute: AppRoute } {
  if (typeof window === 'undefined') {
    return { sourceChannel: 'qr_scan', cityId: 'beijing', initialRoute: 'consent' };
  }
  const params = new URLSearchParams(window.location.search);
  const sourceChannel = params.get('source_channel')?.trim() || 'qr_scan';
  const cityId = params.get('city_id')?.trim() || 'beijing';
  const hash = window.location.hash.replace(/^#\/?/, '').split('?')[0];
  const path = window.location.pathname.replace(/^\/+/, '').split('/')[0];
  const target = hash || path;
  let initialRoute: AppRoute = 'consent';
  if (target === 'chat' || target === 'booking' || target === 'privacy' || target === 'consent') {
    initialRoute = target;
  }
  return { sourceChannel, cityId, initialRoute };
}

function safeLoadPersisted(platform: PlatformAdapter): PersistedSession | null {
  const raw = platform.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PersistedSession;
    if (parsed && parsed.sessionId && parsed.candidateId && parsed.sessionToken) {
      return parsed;
    }
  } catch {
    platform.removeItem(STORAGE_KEY);
  }
  return null;
}

export const SessionProvider: React.FC<{
  children: React.ReactNode;
  platform?: PlatformAdapter;
}> = ({ children, platform = webPlatformAdapter }) => {
  const initial = useMemo(() => parseInitialParams(), []);
  const restored = useMemo(() => safeLoadPersisted(platform), [platform]);

  const [sourceChannel, setSourceChannel] = useState<string>(() => {
    if (initial.sourceChannel !== 'qr_scan') return initial.sourceChannel;
    return restored?.sourceChannel || 'qr_scan';
  });
  const [cityId, setCityId] = useState<string>(() => restored?.cityId || initial.cityId);
  const [session, setSession] = useState<PersistedSession | null>(restored);
  const [route, setRoute] = useState<AppRoute>(() => {
    if (initial.initialRoute === 'privacy') return 'privacy';
    if (restored) {
      if (initial.initialRoute === 'booking' && restored.activeBooking) return 'booking';
      return initial.initialRoute === 'consent' ? 'chat' : initial.initialRoute;
    }
    return 'consent';
  });
  const [isOnline, setIsOnline] = useState<boolean>(() => platform.isOnline());
  const [isReconnecting, setIsReconnecting] = useState<boolean>(false);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [isSending, setIsSending] = useState<boolean>(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [deletionReceipt, setDeletionReceipt] = useState<ConsentWithdrawResponse | null>(null);

  const sessionRef = useRef<PersistedSession | null>(session);
  sessionRef.current = session;

  // Persist every session update to storage immediately
  useEffect(() => {
    if (session) {
      platform.setItem(STORAGE_KEY, JSON.stringify(session));
    }
  }, [platform, session]);

  const navigate = useCallback((next: AppRoute) => {
    setRoute(next);
    if (typeof window !== 'undefined') {
      const search = window.location.search || '';
      const targetPath = next === 'consent' ? '/' : `/${next}`;
      try {
        window.history.replaceState(null, '', `${targetPath}${search}`);
      } catch {
        // Ignore in sandboxed test environments
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const clearError = useCallback(() => setErrorBanner(null), []);
  const clearDeletionReceipt = useCallback(() => setDeletionReceipt(null), []);

  const refreshSessionFromServer = useCallback(async (): Promise<boolean> => {
    const cur = sessionRef.current;
    if (!cur) return false;
    setIsReconnecting(true);
    try {
      const detail = await contractApi.getSession(cur.sessionId, cur.sessionToken);
      const syncedMessages: ChatMessage[] =
        detail.messages.length > 0
          ? detail.messages.map((m, idx) => ({
              id: m.id || `srv-${idx}`,
              role: m.role,
              text: m.text ?? m.redacted_text ?? '',
              quick_replies: m.quick_replies ?? [],
              actions: m.actions ?? [],
              citations: m.citations ?? [],
              stations: m.stations ?? [],
              created_at: m.created_at,
            }))
          : cur.messages;

      setSession((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          sessionState: detail.state,
          progress: detail.progress,
          candidate: detail.candidate,
          activeBooking: detail.active_booking ?? prev.activeBooking,
          messages: syncedMessages,
        };
      });
      setIsOnline(true);
      setLastSyncAt(new Date().toISOString());
      setErrorBanner(null);

      // Flush any offline queued messages sequentially
      if (cur.pendingOutbox.length > 0) {
        const queued = [...cur.pendingOutbox];
        setSession((prev) => (prev ? { ...prev, pendingOutbox: [] } : prev));
        for (const text of queued) {
          const resp = await contractApi.sendMessage(cur.sessionId, text, cur.sessionToken);
          setSession((prev) => {
            if (!prev) return prev;
            const cleaned = prev.messages.filter((m) => !m.pending);
            return {
              ...prev,
              sessionState: resp.state,
              progress: resp.progress,
              candidate: resp.candidate,
              activeBooking: resp.booking ?? prev.activeBooking,
              messages: [
                ...cleaned,
                {
                  id: `u-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
                  role: 'user',
                  text,
                  created_at: new Date().toISOString(),
                },
                {
                  id: `a-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
                  role: 'assistant',
                  text: resp.reply,
                  quick_replies: resp.quick_replies,
                  actions: resp.actions,
                  citations: resp.citations,
                  stations: resp.stations,
                  created_at: new Date().toISOString(),
                },
              ],
            };
          });
        }
      }
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        // Session expired or withdrawn remotely
        platform.removeItem(STORAGE_KEY);
        setSession(null);
        setRoute('consent');
        setErrorBanner('原会话已结束或被删除，请重新阅读告知同意后开始。');
        return false;
      }
      if (err instanceof ApiError && err.isNetworkError) {
        setIsOnline(false);
      }
      return false;
    } finally {
      setIsReconnecting(false);
    }
  }, [platform]);

  // Listen to browser network changes + automatic reconnect sync
  useEffect(() => {
    const unsubscribe = platform.onNetworkChange((online) => {
      setIsOnline(online);
      if (online && sessionRef.current) {
        void refreshSessionFromServer();
      }
    });
    return unsubscribe;
  }, [platform, refreshSessionFromServer]);

  // Initial background sync if we restored a session from localStorage
  useEffect(() => {
    if (restored && platform.isOnline()) {
      void refreshSessionFromServer();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Periodic reconnect probe while offline
  useEffect(() => {
    if (isOnline || !session) return;
    const timer = window.setInterval(async () => {
      if (!platform.isOnline()) return;
      const ok = await contractApi.healthCheck();
      if (ok) {
        setIsOnline(true);
        void refreshSessionFromServer();
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [isOnline, platform, refreshSessionFromServer, session]);

  const startSessionWithConsent = useCallback(
    async (opts?: { cityId?: string; sourceChannel?: string }) => {
      const targetCity = opts?.cityId || cityId;
      const targetChannel = opts?.sourceChannel || sourceChannel;
      const consentAt = new Date().toISOString();
      setIsSending(true);
      setErrorBanner(null);
      setDeletionReceipt(null);
      try {
        const created = await contractApi.createSession({
          city_id: targetCity,
          source_channel: targetChannel,
          consent_version: CONSENT_VERSION,
          consent_at: consentAt,
          channel: platform.runtime === 'taro_weapp' ? 'miniprogram' : 'wechat_h5',
        });

        // Also explicitly record consent on Task 5 endpoint (no-op / idempotent if separate microservice)
        try {
          await contractApi.recordConsent(
            {
              candidate_id: created.candidate_id,
              consent_version: CONSENT_VERSION,
              channel: platform.runtime === 'taro_weapp' ? 'miniprogram' : 'wechat_h5',
              consented_at: consentAt,
            },
            created.session_token,
          );
        } catch {
          // If connecting strictly to Task 1 without Task 5 mounted on same origin, session already stored consent_version & consent_at
        }

        const nextSession: PersistedSession = {
          sessionId: created.session_id,
          candidateId: created.candidate_id,
          sessionToken: created.session_token,
          cityId: created.city_id || targetCity,
          sourceChannel: created.source_channel || targetChannel,
          consentVersion: created.consent_version || CONSENT_VERSION,
          consentAt: created.consent_at || consentAt,
          sessionState: 'collecting',
          progress: created.progress,
          candidate: created.candidate ?? null,
          messages: [
            {
              id: `welcome-${Date.now()}`,
              role: 'assistant',
              text: created.welcome_reply,
              quick_replies: created.quick_replies,
              created_at: new Date().toISOString(),
            },
          ],
          activeBooking: null,
          handoff: null,
          pendingOutbox: [],
        };
        setSourceChannel(nextSession.sourceChannel);
        setCityId(nextSession.cityId);
        setSession(nextSession);
        setIsOnline(true);
        setLastSyncAt(new Date().toISOString());
        navigate('chat');
      } catch (err) {
        if (err instanceof ApiError && err.isNetworkError) {
          setIsOnline(false);
        }
        setErrorBanner(err instanceof Error ? err.message : '启动对话失败，请稍后重试。');
        throw err;
      } finally {
        setIsSending(false);
      }
    },
    [cityId, navigate, platform.runtime, sourceChannel],
  );

  const sendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      const cur = sessionRef.current;
      if (!text || !cur) return;

      const optimisticMsg: ChatMessage = {
        id: `u-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
        role: 'user',
        text,
        created_at: new Date().toISOString(),
        pending: !platform.isOnline(),
      };

      if (!platform.isOnline()) {
        setIsOnline(false);
        setSession((prev) =>
          prev
            ? {
                ...prev,
                messages: [...prev.messages, optimisticMsg],
                pendingOutbox: [...prev.pendingOutbox, text],
              }
            : prev,
        );
        return;
      }

      setSession((prev) => (prev ? { ...prev, messages: [...prev.messages, optimisticMsg] } : prev));
      setIsSending(true);
      setErrorBanner(null);

      try {
        const resp = await contractApi.sendMessage(cur.sessionId, text, cur.sessionToken);
        const assistantMsg: ChatMessage = {
          id: `a-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
          role: 'assistant',
          text: resp.reply,
          quick_replies: resp.quick_replies,
          actions: resp.actions,
          citations: resp.citations,
          stations: resp.stations,
          created_at: new Date().toISOString(),
        };
        setSession((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            sessionState: resp.state,
            progress: resp.progress,
            candidate: resp.candidate,
            activeBooking: resp.booking ?? prev.activeBooking,
            messages: [...prev.messages, assistantMsg],
          };
        });
        setIsOnline(true);
        setLastSyncAt(new Date().toISOString());
      } catch (err) {
        if (err instanceof ApiError && err.isNetworkError) {
          setIsOnline(false);
          setSession((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              messages: prev.messages.map((m) => (m.id === optimisticMsg.id ? { ...m, pending: true } : m)),
              pendingOutbox: [...prev.pendingOutbox, text],
            };
          });
        } else {
          setErrorBanner(err instanceof Error ? err.message : '发送消息失败，请重试。');
        }
      } finally {
        setIsSending(false);
      }
    },
    [platform],
  );

  const triggerHandoff = useCallback(async (reason = 'candidate_clicked_handoff'): Promise<HandoffDTO | null> => {
    const cur = sessionRef.current;
    if (!cur) return null;
    setIsSending(true);
    setErrorBanner(null);
    try {
      const ho = await contractApi.createHandoff(
        {
          session_id: cur.sessionId,
          candidate_id: cur.candidateId,
          city_id: cur.cityId,
          reason,
          summary: `当前报名进度 ${cur.progress.done}/${cur.progress.total}，来源渠道 ${cur.sourceChannel}`,
        },
        cur.sessionToken,
      );
      setSession((prev) =>
        prev
          ? {
              ...prev,
              sessionState: 'handoff',
              handoff: ho,
              messages: [
                ...prev.messages,
                {
                  id: `ho-${Date.now()}`,
                  role: 'assistant',
                  text: `已为您接通人工招聘专员排队（工单号 ${ho.id}），预计 ${ho.estimated_wait_minutes ?? 3} 分钟内致电联系；您也可随时拨打咨询专线 ${ho.hotline ?? '400-800-9527'}。`,
                  actions: ['handoff'],
                  quick_replies: ['继续完成报名', '查看附近站点'],
                  created_at: new Date().toISOString(),
                },
              ],
            }
          : prev,
      );
      return ho;
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '转人工提交失败，请直接拨打 400-800-9527。');
      return null;
    } finally {
      setIsSending(false);
    }
  }, []);

  const bookSlot = useCallback(
    async (station: StationDTO, slotStart: string): Promise<BookingDTO | null> => {
      const cur = sessionRef.current;
      if (!cur) return null;
      setIsSending(true);
      setErrorBanner(null);
      try {
        const booking = await contractApi.createBooking(
          {
            candidate_id: cur.candidateId,
            station_id: station.id,
            slot_start: slotStart,
          },
          cur.sessionToken,
        );
        const enriched: BookingDTO = {
          ...booking,
          station_name: booking.station_name || station.name,
          station_address: booking.station_address || station.address,
          lat: booking.lat ?? station.lat,
          lng: booking.lng ?? station.lng,
          manager_name_masked: booking.manager_name_masked || station.manager_name_masked,
          manager_virtual_phone: booking.manager_virtual_phone || station.manager_virtual_phone,
          arrival_checklist: booking.arrival_checklist?.length ? booking.arrival_checklist : station.arrival_checklist,
        };
        setSession((prev) =>
          prev
            ? {
                ...prev,
                sessionState: 'booked',
                activeBooking: enriched,
                candidate: prev.candidate
                  ? { ...prev.candidate, status: 'booked', station_id: station.id }
                  : prev.candidate,
                messages: [
                  ...prev.messages,
                  {
                    id: `bk-${Date.now()}`,
                    role: 'assistant',
                    text: `预约成功！已为您锁定「${enriched.station_name}」${enriched.slot_label || enriched.slot_start} 的到站面试名额。`,
                    actions: ['booking_confirmed'],
                    created_at: new Date().toISOString(),
                  },
                ],
              }
            : prev,
        );
        navigate('booking');
        return enriched;
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : '预约时段失败，请选择其他时段重试。');
        return null;
      } finally {
        setIsSending(false);
      }
    },
    [navigate],
  );

  const rescheduleBooking = useCallback(
    async (stationId: string, slotStart: string): Promise<BookingDTO | null> => {
      const cur = sessionRef.current;
      if (!cur?.activeBooking) return null;
      setIsSending(true);
      setErrorBanner(null);
      try {
        const updated = await contractApi.rescheduleBooking(
          cur.activeBooking.id,
          { candidate_id: cur.candidateId, station_id: stationId, slot_start: slotStart },
          cur.sessionToken,
        );
        setSession((prev) => (prev ? { ...prev, activeBooking: updated } : prev));
        return updated;
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : '改约失败，请稍后重试。');
        return null;
      } finally {
        setIsSending(false);
      }
    },
    [],
  );

  const cancelBooking = useCallback(async (): Promise<BookingDTO | null> => {
    const cur = sessionRef.current;
    if (!cur?.activeBooking) return null;
    setIsSending(true);
    setErrorBanner(null);
    try {
      const cancelled = await contractApi.cancelBooking(cur.activeBooking.id, cur.sessionToken);
      setSession((prev) =>
        prev
          ? {
              ...prev,
              sessionState: 'completed',
              activeBooking: cancelled,
              candidate: prev.candidate ? { ...prev.candidate, status: 'complete' } : prev.candidate,
            }
          : prev,
      );
      return cancelled;
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '取消预约失败，请稍后重试。');
      return null;
    } finally {
      setIsSending(false);
    }
  }, []);

  const updateCandidateLocal = useCallback((candidate: CandidateContractDTO) => {
    setSession((prev) => (prev ? { ...prev, candidate } : prev));
  }, []);

  const withdrawConsentAndPurge = useCallback(
    async (reason: string): Promise<ConsentWithdrawResponse> => {
      const cur = sessionRef.current;
      if (!cur) {
        throw new Error('当前没有可撤回的有效会话。');
      }
      setIsSending(true);
      setErrorBanner(null);
      try {
        const receipt = await contractApi.withdrawConsent(cur.candidateId, reason, cur.sessionToken);
        // AC #4: Immediately purge ALL local caches (localStorage, sessionStorage) & in-memory session state
        platform.clearAll();
        setSession(null);
        setDeletionReceipt(receipt);
        return receipt;
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : '撤回授权失败，请重试或联系人工。');
        throw err;
      } finally {
        setIsSending(false);
      }
    },
    [platform],
  );

  const value = useMemo<SessionContextValue>(
    () => ({
      platform,
      route,
      navigate,
      sourceChannel,
      cityId,
      setCityId,
      session,
      isOnline,
      isReconnecting,
      lastSyncAt,
      isSending,
      errorBanner,
      clearError,
      deletionReceipt,
      clearDeletionReceipt,
      startSessionWithConsent,
      sendMessage,
      triggerHandoff,
      bookSlot,
      rescheduleBooking,
      cancelBooking,
      refreshSessionFromServer,
      updateCandidateLocal,
      withdrawConsentAndPurge,
    }),
    [
      platform,
      route,
      navigate,
      sourceChannel,
      cityId,
      session,
      isOnline,
      isReconnecting,
      lastSyncAt,
      isSending,
      errorBanner,
      clearError,
      deletionReceipt,
      clearDeletionReceipt,
      startSessionWithConsent,
      sendMessage,
      triggerHandoff,
      bookSlot,
      rescheduleBooking,
      cancelBooking,
      refreshSessionFromServer,
      updateCandidateLocal,
      withdrawConsentAndPurge,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
};

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}
