import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PolicyCard } from '../../src/components/PolicyCard';
import { ProgressStrip } from '../../src/components/ProgressStrip';
import { StationCard } from '../../src/components/StationCard';
import { App } from '../../src/App';
import { contractApi } from '../../src/api/client';

describe('Rich In-Chat Cards & Minor Guard', () => {
  it('renders PolicyCard with mandatory source citation and non-promise disclaimer', () => {
    render(
      <PolicyCard
        citations={[
          {
            doc_name: '2026城市骑手招募与计酬说明',
            version: 'v2.4',
            section: '第 2 章 · 计件规则',
            city_id: 'beijing',
            score: 0.94,
          },
        ]}
      />,
    );
    expect(screen.getByTestId('policy-card')).toHaveTextContent('2026城市骑手招募与计酬说明');
    expect(screen.getByTestId('policy-card')).toHaveTextContent('v2.4');
    expect(screen.getByTestId('policy-disclaimer')).toHaveTextContent('不构成收入或录用承诺');
  });

  it('renders ProgressStrip x/7 bar and expands all 7 fields', async () => {
    const user = userEvent.setup();
    render(
      <ProgressStrip
        progress={{ done: 3, total: 7, fields: ['name', 'birth_ym', 'area_text'] }}
        sourceChannel="poster_bj_01"
      />,
    );
    expect(screen.getByTestId('progress-count')).toHaveTextContent('3/7');
    await user.click(screen.getByTestId('progress-toggle-btn'));
    expect(screen.getByTestId('slot-chip-name')).toHaveTextContent('称呼');
    expect(screen.getByTestId('slot-chip-experience_text')).toHaveTextContent('配送经验');
  });

  it('renders StationCard with distance, open_quota, and invokes booking callback', async () => {
    const onBook = vi.fn();
    const user = userEvent.setup();
    render(
      <StationCard
        stations={[
          {
            id: 'st-bj-wangjing',
            name: '北京望京示范配送站',
            city_id: 'beijing',
            district: '朝阳区',
            address: '望京街道阜通东大街12号',
            lat: 39.9929,
            lng: 116.4732,
            open_quota: 12,
            distance_km: 1.2,
            slots: [
              {
                station_id: 'st-bj-wangjing',
                slot_start: '2026-12-27T10:00:00+08:00',
                slot_label: '明天 10:00-11:00',
                remaining_seats: 4,
              },
            ],
          },
        ]}
        onBookSlot={onBook}
      />,
    );
    expect(screen.getByText(/1\.2 km/)).toBeInTheDocument();
    expect(screen.getByText(/在招 12 人/)).toBeInTheDocument();
    await user.click(screen.getByTestId('book-slot-st-bj-wangjing'));
    expect(onBook).toHaveBeenCalledWith(expect.objectContaining({ id: 'st-bj-wangjing' }), '2026-12-27T10:00:00+08:00');
  });

  it('displays polite end_minor termination card and locks composer when under 18', async () => {
    vi.spyOn(contractApi, 'createSession').mockResolvedValue({
      session_id: 'sess-minor',
      candidate_id: 'cand-minor',
      session_token: 'tok-minor',
      city_id: 'beijing',
      source_channel: 'qr_scan',
      consent_version: 'v1.0',
      consent_at: '2026-12-26T06:00:00Z',
      welcome_reply: '请问出生年月？',
      quick_replies: ['1995-08'],
      progress: { done: 0, total: 7, fields: [] },
    });
    vi.spyOn(contractApi, 'recordConsent').mockResolvedValue({
      id: 'c1',
      candidate_id: 'cand-minor',
      consent_version: 'v1.0',
      channel: 'wechat_h5',
      purpose: 'rider_recruitment_info_collection',
      status: 'active',
      consented_at: '2026-12-26T06:00:00Z',
    });
    vi.spyOn(contractApi, 'sendMessage').mockResolvedValue({
      reply: '系统核验您未满 18 周岁，已礼貌终止本次报名。',
      quick_replies: ['查看隐私自助中心'],
      progress: { done: 1, total: 7, fields: ['birth_ym'] },
      actions: ['end_minor'],
      state: 'ended_minor',
      citations: [],
      stations: [],
      candidate: {
        id: 'cand-minor',
        birth_ym: '2011-05',
        job_type: 'undecided',
        health_cert: 'unknown',
        source_channel: 'qr_scan',
        city_id: 'beijing',
        status: 'rejected',
        created_at: '2026-12-26T06:00:00Z',
        updated_at: '2026-12-26T06:00:00Z',
      },
    });

    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByTestId('consent-checkbox'));
    await user.click(screen.getByTestId('start-apply-btn'));
    await waitFor(() => expect(screen.getByTestId('chat-input')).toBeInTheDocument());

    await user.type(screen.getByTestId('chat-input'), '2011-05');
    await user.click(screen.getByTestId('chat-send-btn'));

    await waitFor(() => expect(screen.getByTestId('minor-stop-card')).toBeInTheDocument());
    expect(screen.queryByTestId('chat-composer')).not.toBeInTheDocument();
  });
});
