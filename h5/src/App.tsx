import React from 'react';
import { AIBanner } from './components/AIBanner';
import { OfflineBanner } from './components/OfflineBanner';
import { BookingResultPage } from './pages/BookingResultPage';
import { ChatPage } from './pages/ChatPage';
import { ConsentPage } from './pages/ConsentPage';
import { PrivacyCenterPage } from './pages/PrivacyCenterPage';
import type { PlatformAdapter } from './platform/types';
import { SessionProvider, useSession } from './state/sessionStore';

const AppShell: React.FC = () => {
  const { route, errorBanner, clearError } = useSession();

  return (
    <div className="app-shell">
      <AIBanner />
      <OfflineBanner />
      {errorBanner && (
        <div className="error-strip" role="alert" data-testid="global-error-banner">
          <span>{errorBanner}</span>
          <button type="button" className="link-btn" onClick={clearError}>
            关闭
          </button>
        </div>
      )}
      {route === 'consent' && <ConsentPage />}
      {route === 'chat' && <ChatPage />}
      {route === 'booking' && <BookingResultPage />}
      {route === 'privacy' && <PrivacyCenterPage />}
    </div>
  );
};

export const App: React.FC<{ platform?: PlatformAdapter }> = ({ platform }) => (
  <SessionProvider platform={platform}>
    <AppShell />
  </SessionProvider>
);

export default App;
