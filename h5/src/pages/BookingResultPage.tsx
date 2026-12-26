import React, { useState } from 'react';
import { contractApi } from '../api/client';
import type { SlotDTO } from '../api/types';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useSession } from '../state/sessionStore';

export const BookingResultPage: React.FC = () => {
  const { session, platform, navigate, rescheduleBooking, cancelBooking, isSending } = useSession();
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [availableSlots, setAvailableSlots] = useState<SlotDTO[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const booking = session?.activeBooking;

  if (!session || !booking) {
    return (
      <main className="page-container" data-testid="booking-page">
        <section className="info-card">
          <h1>暂无预约记录</h1>
          <p>请先在对话页完成报名信息收集，并在附近站点卡片中选择面试时段。</p>
          <button type="button" className="btn btn--primary" onClick={() => navigate(session ? 'chat' : 'consent')}>
            返回{session ? '对话页选站' : '告知同意页'}
          </button>
        </section>
      </main>
    );
  }

  const isBooked = booking.status === 'booked';
  const navUrl = platform.buildNavigationUrl(
    booking.lat ?? 39.9929,
    booking.lng ?? 116.4732,
    booking.station_name || booking.station_id,
  );
  const virtualPhone = booking.manager_virtual_phone || '400-881-0101,601';
  const virtualPhoneDisplay = booking.manager_virtual_phone_display || '400-881-**** 转 601';
  const checklist = booking.arrival_checklist?.length
    ? booking.arrival_checklist
    : [
        '携带本人有效身份证件（仅用于现场实名核验）',
        '如有食品健康证可一并携带，未办理站点可现场指导',
        '穿着平底鞋，提前 10 分钟到站签到',
      ];

  const openReschedule = async () => {
    setToast(null);
    if (rescheduleOpen) {
      setRescheduleOpen(false);
      return;
    }
    setLoadingSlots(true);
    setRescheduleOpen(true);
    try {
      const slots = await contractApi.getStationSlots(booking.station_id);
      setAvailableSlots(slots);
    } finally {
      setLoadingSlots(false);
    }
  };

  const handlePickNewSlot = async (slotStart: string) => {
    const updated = await rescheduleBooking(booking.station_id, slotStart);
    if (updated) {
      setRescheduleOpen(false);
      setToast(`已改约至：${updated.slot_label || updated.slot_start}`);
    }
  };

  const handleConfirmCancel = async () => {
    const res = await cancelBooking();
    setCancelDialogOpen(false);
    if (res) {
      setToast('预约已取消，您可随时返回对话重新选择站点或时段。');
    }
  };

  return (
    <main className="page-container" data-testid="booking-page">
      <section className={`result-hero ${isBooked ? 'result-hero--ok' : 'result-hero--cancelled'}`}>
        <span className="result-hero__badge" data-testid="booking-status-badge">
          {isBooked ? '✓ 面试预约成功' : '已取消预约'}
        </span>
        <h1 className="result-hero__title">{booking.station_name || booking.station_id}</h1>
        <p className="result-hero__slot" data-testid="booking-slot-text">
          预约时段：{booking.slot_label || booking.slot_start}
        </p>
        <p className="result-hero__sub">
          预约编号：{booking.id} · 渠道：{session.sourceChannel}
        </p>
      </section>

      {toast && (
        <div className="alert-card alert-card--success" role="status" data-testid="booking-toast">
          {toast}
        </div>
      )}

      <section className="info-card">
        <h2 className="section-title">站点地址与联系站长</h2>
        <p className="address-text">{booking.station_address || '请以导航坐标位置为准'}</p>
        <p className="muted-note">
          接待站长：{booking.manager_name_masked || '值班站长'} · 平台隐私虚拟号保护双方真实号码
        </p>

        <div className="action-grid">
          <a
            href={navUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn--primary"
            data-testid="booking-nav-link"
          >
            打开地图导航
          </a>

          <a
            href={`tel:${virtualPhone}`}
            className="btn btn--secondary"
            onClick={() => platform.makePhoneCall(virtualPhone)}
            data-testid="booking-virtual-call-btn"
          >
            拨打站长虚拟号（{virtualPhoneDisplay}）
          </a>
        </div>

        {isBooked && (
          <div className="action-grid action-grid--secondary">
            <button
              type="button"
              className="btn btn--secondary"
              disabled={isSending}
              onClick={() => void openReschedule()}
              data-testid="booking-reschedule-btn"
            >
              {rescheduleOpen ? '收起改约时段' : '改约时间'}
            </button>
            <button
              type="button"
              className="btn btn--danger-outline"
              disabled={isSending}
              onClick={() => setCancelDialogOpen(true)}
              data-testid="booking-cancel-btn"
            >
              取消预约
            </button>
          </div>
        )}

        {rescheduleOpen && isBooked && (
          <div className="reschedule-panel" data-testid="reschedule-panel">
            <h3>选择新的可约面试时段</h3>
            {loadingSlots ? (
              <p className="muted-note">正在加载站点最新时段…</p>
            ) : (
              <div className="station-card__slots">
                {availableSlots.map((slot) => {
                  const isCurrent = slot.slot_start === booking.slot_start;
                  return (
                    <button
                      key={slot.slot_start}
                      type="button"
                      className={`slot-btn ${isCurrent ? 'slot-btn--current' : ''}`}
                      disabled={isSending || isCurrent || slot.remaining_seats <= 0}
                      onClick={() => void handlePickNewSlot(slot.slot_start)}
                      data-testid="reschedule-slot-option"
                    >
                      <span className="slot-btn__time">{slot.slot_label || slot.slot_start}</span>
                      <span className="slot-btn__seats">
                        {isCurrent ? '当前预约时段' : `余 ${slot.remaining_seats} 位 · 改约此时段`}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      <section className="info-card" aria-label="到站面试须知">
        <h2 className="section-title">到站须知（请面试前核对）</h2>
        <ol className="checklist" data-testid="arrival-checklist">
          {checklist.map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ol>
      </section>

      <div className="footer-nav-row">
        <button type="button" className="btn btn--secondary" onClick={() => navigate('chat')} data-testid="back-to-chat-btn">
          返回 AI 对话
        </button>
        <button type="button" className="btn btn--ghost" onClick={() => navigate('privacy')}>
          个人信息自助中心
        </button>
      </div>

      <ConfirmDialog
        open={cancelDialogOpen}
        title="确认取消本次到站面试预约？"
        description="取消后将释放当前站点时段名额，您仍可随时返回对话重新选择站点与时段。"
        confirmLabel="确认取消预约"
        cancelLabel="暂不取消"
        destructive
        busy={isSending}
        onConfirm={() => void handleConfirmCancel()}
        onClose={() => setCancelDialogOpen(false)}
      />
    </main>
  );
};
