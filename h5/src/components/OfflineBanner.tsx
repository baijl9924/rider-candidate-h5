import React from 'react';
import { useSession } from '../state/sessionStore';

export const OfflineBanner: React.FC = () => {
  const { isOnline, isReconnecting, session, refreshSessionFromServer } = useSession();

  if (isOnline && !isReconnecting && (!session || session.pendingOutbox.length === 0)) {
    return null;
  }

  return (
    <div
      className={`status-strip ${isOnline ? 'status-strip--syncing' : 'status-strip--offline'}`}
      role="status"
      aria-live="polite"
      data-testid="offline-banner"
    >
      <div className="status-strip__body">
        {!isOnline ? (
          <span>
            网络已断开，您的报名进度与草稿已本地保存；恢复网络后将自动重连并同步会话。
          </span>
        ) : isReconnecting ? (
          <span>网络已恢复，正在自动重连并同步最新会话进度…</span>
        ) : (
          <span>有 {session?.pendingOutbox.length} 条离线消息待同步…</span>
        )}
      </div>
      <button
        type="button"
        className="status-strip__retry"
        onClick={() => void refreshSessionFromServer()}
        disabled={isReconnecting}
        data-testid="reconnect-retry-btn"
      >
        {isReconnecting ? '重连中' : '立即重连'}
      </button>
    </div>
  );
};
