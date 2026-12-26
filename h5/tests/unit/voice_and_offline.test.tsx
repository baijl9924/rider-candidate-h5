import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { contractApi } from '../../src/api/client';
import { VoiceInputButton } from '../../src/components/VoiceInputButton';
import type { PlatformAdapter } from '../../src/platform/types';

function makeMockPlatform(overrides: Partial<PlatformAdapter> = {}): PlatformAdapter {
  const storage = new Map<string, string>();
  const listeners = new Set<(online: boolean) => void>();
  let online = true;
  return {
    runtime: 'web_h5',
    getItem: (k) => storage.get(k) ?? null,
    setItem: (k, v) => storage.set(k, v),
    removeItem: (k) => {
      storage.delete(k);
    },
    clearAll: () => storage.clear(),
    isOnline: () => online,
    onNetworkChange: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    isSpeechSupported: () => false,
    startSpeechRecognition: () => null,
    makePhoneCall: vi.fn(),
    buildNavigationUrl: (lat, lng, name) => `https://uri.amap.com/marker?position=${lng},${lat}&name=${name}`,
    openNavigation: vi.fn(),
    downloadJsonFile: vi.fn(),
    ...overrides,
    // Helper trigger exposed via custom property in tests if needed
  };
}

describe('Voice Fallback & Offline Disconnect Recovery', () => {
  it('gracefully falls back to text with clear status message when SpeechRecognition is unsupported', async () => {
    const onStatus = vi.fn();
    const user = userEvent.setup();
    render(
      <VoiceInputButton
        platform={makeMockPlatform({ isSpeechSupported: () => false })}
        onTranscript={vi.fn()}
        onStatusMessage={onStatus}
      />,
    );
    await user.click(screen.getByTestId('voice-input-btn'));
    expect(onStatus).toHaveBeenCalledWith(expect.stringContaining('自动回退为文字'));
  });

  it('populates draft transcript when SpeechRecognition succeeds', async () => {
    const onTranscript = vi.fn();
    const onStatus = vi.fn();
    const platform = makeMockPlatform({
      isSpeechSupported: () => true,
      startSpeechRecognition: (cbs) => {
        cbs.onResult('我想在望京跑全职', true);
        cbs.onEnd();
        return { stop: vi.fn() };
      },
    });
    const user = userEvent.setup();
    render(<VoiceInputButton platform={platform} onTranscript={onTranscript} onStatusMessage={onStatus} />);
    await user.click(screen.getByTestId('voice-input-btn'));
    expect(onTranscript).toHaveBeenCalledWith('我想在望京跑全职', true);
  });

  it('shows offline banner on network drop and recovers session + flushes pending message on reconnect', async () => {
    let online = true;
    let netListener: ((v: boolean) => void) | null = null;
    const platform = makeMockPlatform({
      isOnline: () => online,
      onNetworkChange: (fn) => {
        netListener = fn;
        return () => {
          netListener = null;
        };
      },
    });

    vi.spyOn(contractApi, 'createSession').mockResolvedValue({
      session_id: 'sess-net-1',
      candidate_id: 'cand-net-1',
      session_token: 'tok-net-1',
      city_id: 'beijing',
      source_channel: 'poster_bj_01',
      consent_version: 'v1.0',
      consent_at: '2026-12-26T06:00:00Z',
      welcome_reply: '您好，请问怎么称呼？',
      quick_replies: ['王先生'],
      progress: { done: 0, total: 7, fields: [] },
    });
    vi.spyOn(contractApi, 'recordConsent').mockResolvedValue({
      id: 'c1',
      candidate_id: 'cand-net-1',
      consent_version: 'v1.0',
      channel: 'wechat_h5',
      purpose: 'rider_recruitment_info_collection',
      status: 'active',
      consented_at: '2026-12-26T06:00:00Z',
    });
    const getSessSpy = vi.spyOn(contractApi, 'getSession').mockResolvedValue({
      session_id: 'sess-net-1',
      candidate_id: 'cand-net-1',
      city_id: 'beijing',
      source_channel: 'poster_bj_01',
      state: 'collecting',
      progress: { done: 1, total: 7, fields: ['name'] },
      candidate: {
        id: 'cand-net-1',
        name_masked: '王**',
        job_type: 'undecided',
        health_cert: 'unknown',
        source_channel: 'poster_bj_01',
        city_id: 'beijing',
        status: 'collecting',
        created_at: '2026-12-26T06:00:00Z',
        updated_at: '2026-12-26T06:00:00Z',
      },
      messages: [
        { id: 'm1', role: 'assistant', text: '您好，请问怎么称呼？', created_at: '2026-12-26T06:00:00Z' },
      ],
    });
    const sendSpy = vi.spyOn(contractApi, 'sendMessage').mockResolvedValue({
      reply: '已记录称呼，请问出生年月？',
      quick_replies: ['1995-08'],
      progress: { done: 1, total: 7, fields: ['name'] },
      actions: [],
      state: 'collecting',
      citations: [],
      stations: [],
      candidate: {
        id: 'cand-net-1',
        name_masked: '王**',
        job_type: 'undecided',
        health_cert: 'unknown',
        source_channel: 'poster_bj_01',
        city_id: 'beijing',
        status: 'collecting',
        created_at: '2026-12-26T06:00:00Z',
        updated_at: '2026-12-26T06:00:00Z',
      },
    });

    const user = userEvent.setup();
    render(<App platform={platform} />);
    await user.click(screen.getByTestId('consent-checkbox'));
    await user.click(screen.getByTestId('start-apply-btn'));
    await waitFor(() => expect(screen.getByTestId('chat-page')).toBeInTheDocument());

    // Simulate network drop
    online = false;
    act(() => netListener?.(false));
    expect(screen.getByTestId('offline-banner')).toHaveTextContent('网络已断开');

    // User queues a message while offline
    await user.type(screen.getByTestId('chat-input'), '王先生');
    await user.click(screen.getByTestId('chat-send-btn'));
    expect(screen.getByText(/离线暂存/)).toBeInTheDocument();

    // Simulate network reconnect -> auto-sync & flush outbox!
    online = true;
    await act(async () => {
      netListener?.(true);
    });

    await waitFor(() => expect(getSessSpy).toHaveBeenCalledWith('sess-net-1', 'tok-net-1'));
    await waitFor(() => expect(sendSpy).toHaveBeenCalledWith('sess-net-1', '王先生', 'tok-net-1'));
    await waitFor(() => expect(screen.getByTestId('progress-count')).toHaveTextContent('1/7'));
  });
});
