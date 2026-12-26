/**
 * Cross-platform adapter contract enabling 100% business logic reuse
 * between Web H5 and Taro WeChat Mini-Program builds.
 */

export interface SpeechSessionHandle {
  stop: () => void;
}

export interface SpeechCallbacks {
  onResult: (transcript: string, isFinal: boolean) => void;
  onError: (userMessage: string) => void;
  onEnd: () => void;
}

export interface PlatformAdapter {
  readonly runtime: 'web_h5' | 'taro_weapp';

  // Persistent KV storage
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  clearAll(): void;

  // Network awareness
  isOnline(): boolean;
  onNetworkChange(listener: (online: boolean) => void): () => void;

  // Voice-to-text recognition with graceful fallback
  isSpeechSupported(): boolean;
  startSpeechRecognition(callbacks: SpeechCallbacks): SpeechSessionHandle | null;

  // Native capabilities: phone call, map navigation, JSON file export
  makePhoneCall(phoneNumber: string): void;
  buildNavigationUrl(lat: number, lng: number, name: string): string;
  openNavigation(lat: number, lng: number, name: string): void;
  downloadJsonFile(filename: string, data: unknown): void;
}
