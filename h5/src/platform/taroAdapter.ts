/**
 * Taro 4 WeChat Mini-Program Platform Adapter (同源适配层).
 *
 * When compiled under Taro (`taro build --type weapp`), swap `webPlatformAdapter`
 * with `createTaroPlatformAdapter(Taro)` so all Contract v1 API calls, session
 * persistence, offline recovery, consent gating, and privacy self-service reuse
 * 100% identical React + TypeScript source code.
 */

import type { PlatformAdapter, SpeechCallbacks, SpeechSessionHandle } from './types';

export interface TaroRuntimeLike {
  getStorageSync: (key: string) => string;
  setStorageSync: (key: string, value: string) => void;
  removeStorageSync: (key: string) => void;
  clearStorageSync: () => void;
  onNetworkStatusChange: (cb: (res: { isConnected: boolean }) => void) => void;
  makePhoneCall: (opts: { phoneNumber: string }) => void;
  openLocation: (opts: { latitude: number; longitude: number; name: string; scale?: number }) => void;
  setClipboardData?: (opts: { data: string }) => void;
  showToast?: (opts: { title: string; icon?: string }) => void;
}

export function createTaroPlatformAdapter(taro: TaroRuntimeLike): PlatformAdapter {
  let online = true;
  const listeners = new Set<(v: boolean) => void>();

  taro.onNetworkStatusChange((res) => {
    online = Boolean(res.isConnected);
    for (const fn of listeners) fn(online);
  });

  return {
    runtime: 'taro_weapp',
    getItem(key) {
      const val = taro.getStorageSync(key);
      return val ? String(val) : null;
    },
    setItem(key, value) {
      taro.setStorageSync(key, value);
    },
    removeItem(key) {
      taro.removeStorageSync(key);
    },
    clearAll() {
      taro.clearStorageSync();
    },
    isOnline() {
      return online;
    },
    onNetworkChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    isSpeechSupported() {
      // WeChat Mini-Program uses WechatSI plugin / RecorderManager; fallback to text if unavailable
      return false;
    },
    startSpeechRecognition(callbacks: SpeechCallbacks): SpeechSessionHandle | null {
      callbacks.onError('小程序端需接入微信同声传译插件，当前已自动回退文字与快捷选项输入。');
      callbacks.onEnd();
      return null;
    },
    makePhoneCall(phoneNumber) {
      taro.makePhoneCall({ phoneNumber: phoneNumber.replace(/,.*/, '') });
    },
    buildNavigationUrl(lat, lng, name) {
      return `https://uri.amap.com/marker?position=${lng},${lat}&name=${encodeURIComponent(name)}`;
    },
    openNavigation(lat, lng, name) {
      taro.openLocation({ latitude: lat, longitude: lng, name, scale: 16 });
    },
    downloadJsonFile(_filename, data) {
      const serialized = JSON.stringify(data, null, 2);
      taro.setClipboardData?.({ data: serialized });
      taro.showToast?.({ title: '个人信息副本 JSON 已复制', icon: 'none' });
    },
  };
}
