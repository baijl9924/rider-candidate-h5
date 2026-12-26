import React, { useEffect, useRef, useState } from 'react';
import { SUPPORT_HOTLINE, type StationDTO } from '../api/types';
import { PolicyCard } from '../components/PolicyCard';
import { ProgressStrip } from '../components/ProgressStrip';
import { StationCard } from '../components/StationCard';
import { VoiceInputButton } from '../components/VoiceInputButton';
import { useSession } from '../state/sessionStore';

export const ChatPage: React.FC = () => {
  const {
    session,
    platform,
    isSending,
    sendMessage,
    bookSlot,
    triggerHandoff,
    navigate,
  } = useSession();

  const [draft, setDraft] = useState('');
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [session?.messages.length]);

  if (!session) {
    return (
      <main className="page-container">
        <section className="info-card">
          <h1>尚未开始报名会话</h1>
          <p>请先阅读个人信息收集告知书并勾选同意后开始对话。</p>
          <button type="button" className="btn btn--primary" onClick={() => navigate('consent')}>
            前往告知同意页
          </button>
        </section>
      </main>
    );
  }

  const isMinorEnded = session.sessionState === 'ended_minor';
  const latestAssistant = [...session.messages].reverse().find((m) => m.role === 'assistant');
  const quickReplies = isMinorEnded ? [] : latestAssistant?.quick_replies ?? [];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = draft.trim();
    if (!val || isSending || isMinorEnded) return;
    setDraft('');
    setVoiceStatus(null);
    await sendMessage(val);
  };

  const handleQuickReply = async (text: string) => {
    if (isSending) return;
    if (text === '打开隐私中心' || text === '查看隐私自助中心') {
      navigate('privacy');
      return;
    }
    if (text === '转人工') {
      await triggerHandoff('quick_reply_handoff');
      return;
    }
    await sendMessage(text);
  };

  const handleBook = async (station: StationDTO, slotStart: string) => {
    await bookSlot(station, slotStart);
  };

  return (
    <main className="chat-layout" data-testid="chat-page">
      <div className="chat-top-panel">
        <ProgressStrip progress={session.progress} sourceChannel={session.sourceChannel} />
        {session.activeBooking && (
          <div className="booking-shortcut">
            <span>
              当前预约：{session.activeBooking.station_name}（
              {session.activeBooking.status === 'booked' ? '已预约' : '已取消'}）
            </span>
            <button
              type="button"
              className="link-btn"
              onClick={() => navigate('booking')}
              data-testid="goto-booking-result-btn"
            >
              查看预约结果 →
            </button>
          </div>
        )}
      </div>

      <section className="chat-feed" aria-label="AI 招聘对话记录" data-testid="chat-feed">
        {session.messages.map((msg) => (
          <div
            key={msg.id}
            className={`bubble-row ${msg.role === 'user' ? 'bubble-row--user' : 'bubble-row--assistant'}`}
          >
            <div
              className={`bubble ${msg.role === 'user' ? 'bubble--user' : 'bubble--assistant'} ${
                msg.pending ? 'bubble--pending' : ''
              }`}
              data-testid={`chat-bubble-${msg.role}`}
            >
              <div className="bubble__text">{msg.text}</div>
              {msg.pending && <div className="bubble__pending-tag">离线暂存 · 待重连同步</div>}
            </div>

            {msg.role === 'assistant' && msg.citations && msg.citations.length > 0 && (
              <PolicyCard citations={msg.citations} />
            )}

            {msg.role === 'assistant' && msg.stations && msg.stations.length > 0 && (
              <StationCard stations={msg.stations} onBookSlot={handleBook} disabled={isSending} />
            )}

            {msg.role === 'assistant' && msg.actions?.includes('handoff') && (
              <div className="handoff-card" data-testid="handoff-card">
                <strong>人工招聘专员已接入队列</strong>
                <p>您可直接拨打咨询专线 {SUPPORT_HOTLINE}，或等待专员回电。</p>
                <a
                  href={`tel:${SUPPORT_HOTLINE}`}
                  className="btn btn--secondary"
                  onClick={() => platform.makePhoneCall(SUPPORT_HOTLINE)}
                >
                  拨打人工专线 {SUPPORT_HOTLINE}
                </a>
              </div>
            )}
          </div>
        ))}

        {isMinorEnded && (
          <section className="minor-stop-card" role="status" data-testid="minor-stop-card">
            <h2>已礼貌终止本次报名（未满 18 周岁保护）</h2>
            <p>
              按照劳动保护及骑手岗位安全要求，本岗位仅面向年满 18 周岁求职者开放。AI 已停止继续收集任何信息，本次会话记录将于 24 小时内自动清理。
            </p>
            <div className="minor-stop-card__actions">
              <button type="button" className="btn btn--secondary" onClick={() => navigate('privacy')}>
                前往隐私自助中心立即删除
              </button>
              <a href={`tel:${SUPPORT_HOTLINE}`} className="btn btn--ghost">
                人工咨询 {SUPPORT_HOTLINE}
              </a>
            </div>
          </section>
        )}

        <div ref={feedEndRef} />
      </section>

      {!isMinorEnded && (
        <section className="chat-dock" aria-label="快捷回复与消息输入">
          {quickReplies.length > 0 && (
            <div className="quick-replies" role="group" aria-label="快捷选项" data-testid="quick-replies">
              {quickReplies.map((qr) => (
                <button
                  key={qr}
                  type="button"
                  className="quick-reply-chip"
                  disabled={isSending}
                  onClick={() => void handleQuickReply(qr)}
                  data-testid={`quick-reply-${qr}`}
                >
                  {qr}
                </button>
              ))}
            </div>
          )}

          {voiceStatus && (
            <div className="voice-status" role="status" aria-live="polite" data-testid="voice-status">
              <span>{voiceStatus}</span>
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setVoiceStatus(null);
                  inputRef.current?.focus();
                }}
              >
                改用文字
              </button>
            </div>
          )}

          <form className="composer" onSubmit={handleSubmit} data-testid="chat-composer">
            <VoiceInputButton
              platform={platform}
              disabled={isSending}
              onTranscript={(text) => {
                setDraft(text);
                inputRef.current?.focus();
              }}
              onStatusMessage={setVoiceStatus}
            />
            <input
              ref={inputRef}
              type="text"
              className="composer__input"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="输入回复或问薪资/租车/健康证…"
              aria-label="输入回复或政策咨询问题"
              disabled={isSending}
              data-testid="chat-input"
            />
            <button
              type="submit"
              className="btn btn--primary composer__send"
              disabled={isSending || !draft.trim()}
              data-testid="chat-send-btn"
            >
              {isSending ? '发送中' : '发送'}
            </button>
          </form>
        </section>
      )}
    </main>
  );
};
