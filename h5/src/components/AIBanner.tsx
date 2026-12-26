import React from 'react';
import { SUPPORT_HOTLINE } from '../api/types';
import { useSession } from '../state/sessionStore';

export const AIBanner: React.FC = () => {
  const { route, navigate, session, triggerHandoff, platform, isSending } = useSession();

  const handleHandoffClick = async () => {
    if (session) {
      await triggerHandoff('top_banner_handoff');
      if (route !== 'chat') navigate('chat');
    } else {
      platform.makePhoneCall(SUPPORT_HOTLINE);
    }
  };

  return (
    <header className="ai-banner" data-testid="ai-identity-banner">
      <div className="ai-banner__inner">
        <div className="ai-banner__identity">
          <span className="ai-banner__dot" aria-hidden="true" />
          <span className="ai-banner__text">本服务由 AI 提供 · 可随时转人工</span>
        </div>
        <div className="ai-banner__actions">
          <button
            type="button"
            className="ai-banner__btn"
            onClick={handleHandoffClick}
            disabled={isSending}
            data-testid="banner-handoff-btn"
          >
            转人工
          </button>
          {route !== 'privacy' ? (
            <button
              type="button"
              className="ai-banner__btn ai-banner__btn--ghost"
              onClick={() => navigate('privacy')}
              data-testid="banner-privacy-btn"
            >
              隐私自助
            </button>
          ) : (
            <button
              type="button"
              className="ai-banner__btn ai-banner__btn--ghost"
              onClick={() => navigate(session ? 'chat' : 'consent')}
              data-testid="banner-back-btn"
            >
              返回{session ? '对话' : '首页'}
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
