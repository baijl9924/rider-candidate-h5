import type { PlatformAdapter, SpeechCallbacks, SpeechSessionHandle } from './types';

interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [altIndex: number]: { transcript: string };
    };
  };
}

interface BrowserSpeechRecognitionErrorEvent {
  error: string;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((ev: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const webPlatformAdapter: PlatformAdapter = {
  runtime: 'web_h5',

  getItem(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },

  setItem(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Storage quota or private browsing fallback
    }
  },

  removeItem(key) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore storage access failure
    }
  },

  clearAll() {
    try {
      window.localStorage.clear();
    } catch {
      // Ignore
    }
    try {
      window.sessionStorage.clear();
    } catch {
      // Ignore
    }
  },

  isOnline() {
    return typeof navigator === 'undefined' ? true : navigator.onLine;
  },

  onNetworkChange(listener) {
    const onOnline = () => listener(true);
    const onOffline = () => listener(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  },

  isSpeechSupported() {
    return getSpeechCtor() !== null;
  },

  startSpeechRecognition(callbacks: SpeechCallbacks): SpeechSessionHandle | null {
    const Ctor = getSpeechCtor();
    if (!Ctor) {
      callbacks.onError('当前浏览器暂不支持语音转文字，已为您自动切换为文字输入。');
      callbacks.onEnd();
      return null;
    }

    try {
      const recognition = new Ctor();
      recognition.lang = 'zh-CN';
      recognition.continuous = false;
      recognition.interimResults = true;

      recognition.onresult = (event) => {
        let combined = '';
        let final = false;
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const res = event.results[i];
          if (res?.[0]?.transcript) {
            combined += res[0].transcript;
          }
          if (res?.isFinal) final = true;
        }
        if (combined.trim()) {
          callbacks.onResult(combined.trim(), final);
        }
      };

      recognition.onerror = (event) => {
        const msgMap: Record<string, string> = {
          'not-allowed': '未获取到麦克风权限，已自动回退为文字输入。',
          'service-not-allowed': '语音识别服务暂不可用，请直接使用文字或快捷选项。',
          'no-speech': '未检测到语音输入，请重试或改用文字输入。',
          network: '网络波动导致语音转文字失败，已回退文字输入。',
        };
        callbacks.onError(msgMap[event.error] ?? '语音识别失败，已为您回退为文字输入。');
      };

      recognition.onend = () => {
        callbacks.onEnd();
      };

      recognition.start();
      return {
        stop: () => {
          try {
            recognition.stop();
          } catch {
            // Ignore already stopped
          }
        },
      };
    } catch {
      callbacks.onError('语音输入初始化失败，已自动回退为文字输入。');
      callbacks.onEnd();
      return null;
    }
  },

  makePhoneCall(phoneNumber) {
    const sanitized = phoneNumber.replace(/\s+/g, '');
    window.location.href = `tel:${sanitized}`;
  },

  buildNavigationUrl(lat, lng, name) {
    const encodedName = encodeURIComponent(name);
    return `https://uri.amap.com/marker?position=${lng},${lat}&name=${encodedName}&callnative=1`;
  },

  openNavigation(lat, lng, name) {
    const url = this.buildNavigationUrl(lat, lng, name);
    window.open(url, '_blank', 'noopener,noreferrer');
  },

  downloadJsonFile(filename, data) {
    const content = JSON.stringify(data, null, 2);
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
