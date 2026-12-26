import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { ApiError, contractApi } from '../../src/api/client';

const BOOKED_SESSION = {
  sessionId: 'sess-bk-1',
  candidateId: 'cand-bk-1',
  sessionToken: 'tok-bk-1',
  cityId: 'beijing',
  sourceChannel: 'poster_bj_01',
  consentVersion: 'v1.0',
  consentAt: '2026-12-26T06:00:00Z',
  sessionState: 'booked',
  progress: {
    done: 7,
    total: 7,
    fields: ['name', 'birth_ym', 'area_text', 'job_type', 'has_ebike', 'start_text', 'experience_text'],
  },
  candidate: {
    id: 'cand-bk-1',
    name_masked: '王**',
    job_type: 'fulltime',
    health_cert: 'holding',
    source_channel: 'poster_bj_01',
    city_id: 'beijing',
    station_id: 'st-bj-wangjing',
    status: 'booked',
    created_at: '2026-12-26T06:00:00Z',
    updated_at: '2026-12-26T06:00:00Z',
  },
  messages: [],
  activeBooking: {
    id: 'bk-1001',
    candidate_id: 'cand-bk-1',
    station_id: 'st-bj-wangjing',
    slot_start: '2026-12-27T10:00:00+08:00',
    slot_label: '明天 10:00-11:00',
    status: 'booked',
    station_name: '北京望京示范配送站',
    station_address: '北京市朝阳区望京街道阜通东大街12号院',
    lat: 39.9929,
    lng: 116.4732,
    manager_name_masked: '赵**（站长）',
    manager_virtual_phone: '400-881-0101,601',
    manager_virtual_phone_display: '400-881-**** 转 601',
    arrival_checklist: ['携带有效身份证件', '提前10分钟到达'],
    created_at: '2026-12-26T06:00:00Z',
  },
  handoff: null,
  pendingOutbox: [],
};

describe('BookingResultPage & Contract v1 API Client', () => {
  it('displays navigation link, virtual phone button, arrival checklist, and supports reschedule & cancel', async () => {
    window.localStorage.setItem('rider_h5_session_v1', JSON.stringify(BOOKED_SESSION));
    window.history.replaceState(null, '', '/booking');

    vi.spyOn(contractApi, 'getSession').mockResolvedValue({
      session_id: 'sess-bk-1',
      candidate_id: 'cand-bk-1',
      city_id: 'beijing',
      source_channel: 'poster_bj_01',
      state: 'booked',
      progress: BOOKED_SESSION.progress,
      candidate: BOOKED_SESSION.candidate as never,
      active_booking: BOOKED_SESSION.activeBooking as never,
      messages: [],
    });

    vi.spyOn(contractApi, 'getStationSlots').mockResolvedValue([
      {
        station_id: 'st-bj-wangjing',
        slot_start: '2026-12-27T10:00:00+08:00',
        slot_label: '明天 10:00-11:00',
        remaining_seats: 3,
      },
      {
        station_id: 'st-bj-wangjing',
        slot_start: '2026-12-27T14:30:00+08:00',
        slot_label: '明天 14:30-15:30',
        remaining_seats: 5,
      },
    ]);

    vi.spyOn(contractApi, 'rescheduleBooking').mockResolvedValue({
      ...BOOKED_SESSION.activeBooking,
      status: 'booked',
      slot_start: '2026-12-27T14:30:00+08:00',
      slot_label: '明天 14:30-15:30',
    });

    vi.spyOn(contractApi, 'cancelBooking').mockResolvedValue({
      ...BOOKED_SESSION.activeBooking,
      status: 'cancelled',
    });

    const user = userEvent.setup();
    render(<App />);

    expect(screen.getByTestId('ai-identity-banner')).toBeVisible();
    expect(screen.getByTestId('booking-nav-link')).toHaveAttribute('href', expect.stringContaining('116.4732,39.9929'));
    expect(screen.getByTestId('booking-virtual-call-btn')).toHaveTextContent('400-881-**** 转 601');
    expect(screen.getByTestId('arrival-checklist')).toHaveTextContent('携带有效身份证件');

    // Reschedule
    await user.click(screen.getByTestId('booking-reschedule-btn'));
    const options = await screen.findAllByTestId('reschedule-slot-option');
    expect(options[0]).toBeDisabled();
    await user.click(options[1]);
    await waitFor(() => expect(screen.getByTestId('booking-slot-text')).toHaveTextContent('明天 14:30-15:30'));

    // Cancel via native dialog
    await user.click(screen.getByTestId('booking-cancel-btn'));
    await user.click(screen.getByTestId('confirm-dialog-confirm'));
    await waitFor(() => expect(screen.getByTestId('booking-status-badge')).toHaveTextContent('已取消预约'));
  });

  it('parses Contract v1 {code, message} error payload and forwards X-Session-Token header', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ code: 'SESSION_MISMATCH', message: 'Token invalid' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expect(contractApi.getSession('sess-1', 'tok-xyz')).rejects.toMatchObject({
      status: 403,
      code: 'SESSION_MISMATCH',
      message: 'Token invalid',
    } satisfies Partial<ApiError>);

    const [, init] = fetchMock.mock.calls[0];
    expect((init?.headers as Record<string, string>)['X-Session-Token']).toBe('tok-xyz');
  });

  it('falls back to cancel + create when upstream Task 3 does not implement /reschedule', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'NOT_FOUND', message: 'No reschedule endpoint' }), { status: 404 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'bk-old', status: 'cancelled' }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'bk-new',
            candidate_id: 'cand-1',
            station_id: 'st-1',
            slot_start: '2026-12-28T10:00:00+08:00',
            status: 'booked',
            created_at: '2026-12-26T06:00:00Z',
          }),
          { status: 200 },
        ),
      );

    const updated = await contractApi.rescheduleBooking(
      'bk-old',
      { candidate_id: 'cand-1', station_id: 'st-1', slot_start: '2026-12-28T10:00:00+08:00' },
      'tok-1',
    );
    expect(updated.id).toBe('bk-new');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('classifies fetch TypeError as network offline ApiError', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(contractApi.sendMessage('sess-1', 'hello', 'tok-1')).rejects.toMatchObject({
      code: 'NETWORK_OFFLINE',
      isNetworkError: true,
    });
  });
});
