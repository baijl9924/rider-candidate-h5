import type {
  AgentMessageResponse,
  AgentSessionCreateRequest,
  AgentSessionCreateResponse,
  AgentSessionDetailResponse,
  BookingDTO,
  ConsentChannel,
  ConsentRecordItem,
  ConsentWithdrawResponse,
  DSARItem,
  DSARType,
  HandoffDTO,
  SlotDTO,
  StationDTO,
} from './types';

export class ApiError extends Error {
  status: number;
  code: string;
  isNetworkError: boolean;

  constructor(message: string, status = 0, code = 'UNKNOWN_ERROR', isNetworkError = false) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.isNetworkError = isNetworkError;
  }
}

interface EndpointConfig {
  agentBase: string;
  bookingBase: string;
  privacyBase: string;
}

function getEndpointConfig(): EndpointConfig {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  const shared = (env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');
  return {
    agentBase: (env.VITE_AGENT_API_URL ?? shared).replace(/\/$/, ''),
    bookingBase: (env.VITE_BOOKING_API_URL ?? shared).replace(/\/$/, ''),
    privacyBase: (env.VITE_PRIVACY_API_URL ?? shared).replace(/\/$/, ''),
  };
}

async function requestJson<T>(
  baseUrl: string,
  path: string,
  options: {
    method?: string;
    body?: unknown;
    sessionToken?: string | null;
    timeoutMs?: number;
  } = {},
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 12_000);
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.sessionToken) {
    headers['X-Session-Token'] = options.sessionToken;
  }

  try {
    const res = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
      parsed = null;
    }
    if (!res.ok) {
      const code = typeof parsed?.code === 'string' ? parsed.code : `HTTP_${res.status}`;
      const message =
        typeof parsed?.message === 'string'
          ? parsed.message
          : typeof parsed?.detail === 'string'
            ? parsed.detail
            : `请求失败 (${res.status})`;
      throw new ApiError(message, res.status, code, false);
    }
    return parsed as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError('当前网络连接不稳定，请稍后重试。', 0, 'NETWORK_OFFLINE', true);
  } finally {
    clearTimeout(timeout);
  }
}

export const contractApi = {
  async healthCheck(): Promise<boolean> {
    const { agentBase } = getEndpointConfig();
    try {
      await requestJson<{ status: string }>(agentBase, '/healthz', { timeoutMs: 4000 });
      return true;
    } catch {
      return false;
    }
  },

  // --- Task 1: Agent Sessions ---
  createSession(payload: AgentSessionCreateRequest): Promise<AgentSessionCreateResponse> {
    const { agentBase } = getEndpointConfig();
    return requestJson<AgentSessionCreateResponse>(agentBase, '/api/v1/agent/sessions', {
      method: 'POST',
      body: payload,
    });
  },

  getSession(sessionId: string, sessionToken: string): Promise<AgentSessionDetailResponse> {
    const { agentBase } = getEndpointConfig();
    return requestJson<AgentSessionDetailResponse>(agentBase, `/api/v1/agent/sessions/${encodeURIComponent(sessionId)}`, {
      sessionToken,
    });
  },

  sendMessage(sessionId: string, text: string, sessionToken: string): Promise<AgentMessageResponse> {
    const { agentBase } = getEndpointConfig();
    return requestJson<AgentMessageResponse>(
      agentBase,
      `/api/v1/agent/sessions/${encodeURIComponent(sessionId)}/messages`,
      {
        method: 'POST',
        body: { text },
        sessionToken,
      },
    );
  },

  // --- Task 3: Stations, Bookings & Handoffs ---
  getNearbyStations(cityId: string, areaText?: string | null, limit = 3): Promise<StationDTO[]> {
    const { bookingBase } = getEndpointConfig();
    const params = new URLSearchParams({ city_id: cityId, limit: String(limit) });
    if (areaText) params.set('area_text', areaText);
    return requestJson<StationDTO[]>(bookingBase, `/api/v1/stations/nearby?${params.toString()}`);
  },

  getStationSlots(stationId: string): Promise<SlotDTO[]> {
    const { bookingBase } = getEndpointConfig();
    return requestJson<SlotDTO[]>(bookingBase, `/api/v1/stations/${encodeURIComponent(stationId)}/slots`);
  },

  createBooking(
    payload: { candidate_id: string; station_id: string; slot_start: string },
    sessionToken: string,
  ): Promise<BookingDTO> {
    const { bookingBase } = getEndpointConfig();
    return requestJson<BookingDTO>(bookingBase, '/api/v1/bookings', {
      method: 'POST',
      body: payload,
      sessionToken,
    });
  },

  async rescheduleBooking(
    bookingId: string,
    payload: { candidate_id: string; station_id: string; slot_start: string },
    sessionToken: string,
  ): Promise<BookingDTO> {
    const { bookingBase } = getEndpointConfig();
    try {
      return await requestJson<BookingDTO>(bookingBase, `/api/v1/bookings/${encodeURIComponent(bookingId)}/reschedule`, {
        method: 'POST',
        body: { station_id: payload.station_id, slot_start: payload.slot_start },
        sessionToken,
      });
    } catch (err) {
      // Fallback for upstream Task 3 deployments exposing cancel + create only
      if (err instanceof ApiError && (err.status === 404 || err.status === 405)) {
        await this.cancelBooking(bookingId, sessionToken);
        return this.createBooking(payload, sessionToken);
      }
      throw err;
    }
  },

  cancelBooking(bookingId: string, sessionToken: string): Promise<BookingDTO> {
    const { bookingBase } = getEndpointConfig();
    return requestJson<BookingDTO>(bookingBase, `/api/v1/bookings/${encodeURIComponent(bookingId)}/cancel`, {
      method: 'POST',
      sessionToken,
    });
  },

  createHandoff(
    payload: { session_id: string; candidate_id: string; city_id: string; reason: string; summary?: string },
    sessionToken: string,
  ): Promise<HandoffDTO> {
    const { bookingBase } = getEndpointConfig();
    return requestJson<HandoffDTO>(bookingBase, '/api/v1/handoffs', {
      method: 'POST',
      body: payload,
      sessionToken,
    });
  },

  // --- Task 5: Consent & DSAR ---
  recordConsent(
    payload: {
      candidate_id: string;
      consent_version: string;
      channel: ConsentChannel;
      consented_at: string;
      purpose?: string;
    },
    sessionToken: string,
  ): Promise<ConsentRecordItem> {
    const { privacyBase } = getEndpointConfig();
    return requestJson<ConsentRecordItem>(privacyBase, '/api/v1/consents', {
      method: 'POST',
      body: {
        purpose: 'rider_recruitment_info_collection',
        ...payload,
      },
      sessionToken,
    });
  },

  listConsents(candidateId: string, sessionToken: string): Promise<ConsentRecordItem[]> {
    const { privacyBase } = getEndpointConfig();
    return requestJson<ConsentRecordItem[]>(privacyBase, `/api/v1/consents/${encodeURIComponent(candidateId)}`, {
      sessionToken,
    });
  },

  withdrawConsent(candidateId: string, reason: string, sessionToken: string): Promise<ConsentWithdrawResponse> {
    const { privacyBase } = getEndpointConfig();
    return requestJson<ConsentWithdrawResponse>(privacyBase, '/api/v1/consents/withdraw', {
      method: 'POST',
      body: { candidate_id: candidateId, reason },
      sessionToken,
    });
  },

  async executeDsar(
    candidateId: string,
    requestType: DSARType,
    sessionToken: string,
    payload: Record<string, unknown> = {},
    channel: ConsentChannel = 'wechat_h5',
  ): Promise<DSARItem> {
    const { privacyBase } = getEndpointConfig();
    const created = await requestJson<DSARItem>(privacyBase, '/api/v1/dsar', {
      method: 'POST',
      body: {
        candidate_id: candidateId,
        request_type: requestType,
        channel,
        payload,
      },
      sessionToken,
    });
    return requestJson<DSARItem>(privacyBase, `/api/v1/dsar/${encodeURIComponent(created.id)}/process`, {
      method: 'POST',
      sessionToken,
    });
  },
};
