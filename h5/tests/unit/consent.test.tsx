import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { contractApi } from '../../src/api/client';
import { createTaroPlatformAdapter } from '../../src/platform/taroAdapter';

describe('ConsentPage & Channel Entry', () => {
  it('captures source_channel from URL, shows persistent AI banner, and blocks entry until consent is ticked', async () => {
    window.history.replaceState(null, '', '/?source_channel=poster_bj_01');
    const user = userEvent.setup();
    render(<App />);

    expect(screen.getByTestId('ai-identity-banner')).toHaveTextContent('本服务由 AI 提供 · 可随时转人工');
    expect(screen.getByTestId('source-channel-badge')).toHaveTextContent('poster_bj_01');
    expect(screen.getByTestId('consent-version-badge')).toHaveTextContent('v1.0');

    const startBtn = screen.getByTestId('start-apply-btn');
    expect(startBtn).toBeDisabled();

    // Decline path reveals phone hotline consultation without collecting data
    await user.click(screen.getByTestId('decline-consent-btn'));
    expect(screen.getByTestId('decline-hotline-panel')).toBeInTheDocument();
    expect(screen.getByTestId('decline-call-link')).toHaveAttribute('href', 'tel:400-800-9527');
  });

  it('submits consent_version, consent_at and source_channel via Contract v1 API on agreement', async () => {
    window.history.replaceState(null, '', '/?source_channel=poster_sh_09');
    const createSpy = vi.spyOn(contractApi, 'createSession').mockResolvedValue({
      session_id: 'sess-test-1',
      candidate_id: 'cand-test-1',
      session_token: 'tok-test-1',
      city_id: 'shanghai',
      source_channel: 'poster_sh_09',
      consent_version: 'v1.0',
      consent_at: '2026-12-26T06:00:00.000Z',
      welcome_reply: '您好，欢迎报名！',
      quick_replies: ['王先生', '转人工'],
      progress: { done: 0, total: 7, fields: [] },
    });
    const consentSpy = vi.spyOn(contractApi, 'recordConsent').mockResolvedValue({
      id: 'cons-1',
      candidate_id: 'cand-test-1',
      consent_version: 'v1.0',
      channel: 'wechat_h5',
      purpose: 'rider_recruitment_info_collection',
      status: 'active',
      consented_at: '2026-12-26T06:00:00.000Z',
    });

    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByTestId('city-btn-shanghai'));
    await user.click(screen.getByTestId('consent-checkbox'));
    expect(screen.getByTestId('start-apply-btn')).toBeEnabled();
    await user.click(screen.getByTestId('start-apply-btn'));

    await waitFor(() => expect(screen.getByTestId('chat-page')).toBeInTheDocument());
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        city_id: 'shanghai',
        source_channel: 'poster_sh_09',
        consent_version: 'v1.0',
      }),
    );
    expect(createSpy.mock.calls[0][0].consent_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(consentSpy).toHaveBeenCalledTimes(1);
    // AI banner remains visible on Chat page
    expect(screen.getByTestId('ai-identity-banner')).toBeVisible();
  });

  it('Taro platform adapter maps storage, call, location, and speech fallback cleanly', () => {
    const store = new Map<string, string>();
    const makePhoneCall = vi.fn();
    const openLocation = vi.fn();
    const setClipboardData = vi.fn();
    const netHandlers: Array<(res: { isConnected: boolean }) => void> = [];

    const adapter = createTaroPlatformAdapter({
      getStorageSync: (k) => store.get(k) ?? '',
      setStorageSync: (k, v) => {
        store.set(k, v);
      },
      removeStorageSync: (k) => {
        store.delete(k);
      },
      clearStorageSync: () => store.clear(),
      onNetworkStatusChange: (cb) => {
        netHandlers.push(cb);
      },
      makePhoneCall,
      openLocation,
      setClipboardData,
    });

    expect(adapter.runtime).toBe('taro_weapp');
    adapter.setItem('k', 'v');
    expect(adapter.getItem('k')).toBe('v');
    adapter.makePhoneCall('400-881-0101,601');
    expect(makePhoneCall).toHaveBeenCalledWith({ phoneNumber: '400-881-0101' });
    adapter.openNavigation(39.99, 116.47, '望京站');
    expect(openLocation).toHaveBeenCalledWith({ latitude: 39.99, longitude: 116.47, name: '望京站', scale: 16 });
    adapter.downloadJsonFile('copy.json', { ok: true });
    expect(setClipboardData).toHaveBeenCalled();

    const listener = vi.fn();
    adapter.onNetworkChange(listener);
    netHandlers.forEach((fn) => fn({ isConnected: false }));
    expect(listener).toHaveBeenCalledWith(false);
    expect(adapter.isOnline()).toBe(false);
  });
});
