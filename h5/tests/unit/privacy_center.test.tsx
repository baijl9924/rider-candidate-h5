import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { contractApi } from '../../src/api/client';
import { webPlatformAdapter } from '../../src/platform/webAdapter';

const SEEDED_SESSION = {
  sessionId: 'sess-priv-1',
  candidateId: 'cand-priv-1',
  sessionToken: 'tok-priv-1',
  cityId: 'beijing',
  sourceChannel: 'poster_bj_01',
  consentVersion: 'v1.0',
  consentAt: '2026-12-26T06:00:00Z',
  sessionState: 'completed',
  progress: {
    done: 7,
    total: 7,
    fields: ['name', 'birth_ym', 'area_text', 'job_type', 'has_ebike', 'start_text', 'experience_text'],
  },
  candidate: {
    id: 'cand-priv-1',
    name_masked: '王**',
    phone_masked: '138****8000',
    birth_ym: '1995-08',
    area_text: '朝阳区望京街道',
    job_type: 'fulltime',
    has_ebike: true,
    start_text: '本周内可到岗',
    experience_text: '有1年外卖配送经验',
    health_cert: 'holding',
    source_channel: 'poster_bj_01',
    city_id: 'beijing',
    status: 'complete',
    consent_version: 'v1.0',
    consent_at: '2026-12-26T06:00:00Z',
    created_at: '2026-12-26T06:00:00Z',
    updated_at: '2026-12-26T06:00:00Z',
  },
  messages: [{ id: 'm1', role: 'assistant', text: '欢迎回来', created_at: '2026-12-26T06:00:00Z' }],
  activeBooking: null,
  handoff: null,
  pendingOutbox: [],
};

describe('Privacy Self-Service Center (4 PIPL Rights + Cache Purge)', () => {
  it('supports view, rectify, JSON copy export, and consent withdrawal clearing localStorage & sessionStorage', async () => {
    window.localStorage.setItem('rider_h5_session_v1', JSON.stringify(SEEDED_SESSION));
    window.sessionStorage.setItem('ephemeral_cache', 'should_be_cleared');
    window.history.replaceState(null, '', '/privacy');

    vi.spyOn(contractApi, 'getSession').mockResolvedValue({
      session_id: 'sess-priv-1',
      candidate_id: 'cand-priv-1',
      city_id: 'beijing',
      source_channel: 'poster_bj_01',
      state: 'completed',
      progress: SEEDED_SESSION.progress,
      candidate: SEEDED_SESSION.candidate as never,
      messages: [],
    });

    vi.spyOn(contractApi, 'executeDsar').mockImplementation(async (_cid, reqType, _tok, payload) => {
      if (reqType === 'view') {
        return {
          id: 'dsar-v',
          candidate_id: 'cand-priv-1',
          request_type: 'view',
          channel: 'wechat_h5',
          status: 'completed',
          due_at: '2027-01-10T00:00:00Z',
          sla_status: 'completed',
          created_at: '2026-12-26T06:00:00Z',
          result: { candidate: SEEDED_SESSION.candidate, consents: [] },
        };
      }
      if (reqType === 'rectify') {
        return {
          id: 'dsar-r',
          candidate_id: 'cand-priv-1',
          request_type: 'rectify',
          channel: 'wechat_h5',
          status: 'completed',
          due_at: '2027-01-10T00:00:00Z',
          sla_status: 'completed',
          created_at: '2026-12-26T06:00:00Z',
          result: {
            candidate: { ...SEEDED_SESSION.candidate, area_text: payload?.area_text ?? '海淀区中关村街道' },
          },
        };
      }
      return {
        id: 'dsar-e',
        candidate_id: 'cand-priv-1',
        request_type: 'export_copy',
        channel: 'wechat_h5',
        status: 'completed',
        due_at: '2027-01-10T00:00:00Z',
        sla_status: 'completed',
        created_at: '2026-12-26T06:00:00Z',
        result: { export_schema: 'rider-recruitment-dsar-copy-v1', candidate: SEEDED_SESSION.candidate },
      };
    });

    const downloadSpy = vi.spyOn(webPlatformAdapter, 'downloadJsonFile').mockImplementation(() => {});
    const withdrawSpy = vi.spyOn(contractApi, 'withdrawConsent').mockResolvedValue({
      receipt_id: 'rcpt-purge-999',
      candidate_id: 'cand-priv-1',
      status: 'deleted',
      shredded_tokens_count: 2,
      deleted_messages_count: 5,
      message: '已销毁全部数据并清空本地缓存',
    });

    const user = userEvent.setup();
    render(<App />);

    // 1. View
    await waitFor(() => expect(screen.getByTestId('pv-name')).toHaveTextContent('王**'));
    expect(screen.getByTestId('pv-phone')).toHaveTextContent('138****8000');

    // 2. Rectify
    await user.click(screen.getByTestId('privacy-tab-rectify'));
    const areaInput = screen.getByTestId('rectify-area-input');
    await user.clear(areaInput);
    await user.type(areaInput, '海淀区中关村街道');
    await user.click(screen.getByTestId('rectify-save-btn'));
    await waitFor(() => expect(screen.getByTestId('pv-area')).toHaveTextContent('海淀区中关村街道'));

    // 3. Export JSON copy
    await user.click(screen.getByTestId('privacy-tab-export'));
    await user.click(screen.getByTestId('export-json-btn'));
    await waitFor(() => expect(downloadSpy).toHaveBeenCalledWith('rider-personal-data-cand-priv-1.json', expect.any(Object)));
    expect(screen.getByTestId('export-json-preview')).toHaveTextContent('rider-recruitment-dsar-copy-v1');

    // 4. Withdraw consent & verify localStorage + sessionStorage are completely wiped
    await user.click(screen.getByTestId('withdraw-consent-btn'));
    await user.click(screen.getByTestId('confirm-dialog-confirm'));

    await waitFor(() => expect(withdrawSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId('consent-page')).toBeInTheDocument());
    expect(screen.getByTestId('deletion-receipt-banner')).toHaveTextContent('rcpt-purge-999');
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });
});
