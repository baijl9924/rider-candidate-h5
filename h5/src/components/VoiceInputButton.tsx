import React, { useEffect, useRef, useState } from 'react';
import type { PlatformAdapter, SpeechSessionHandle } from '../platform/types';

interface VoiceInputButtonProps {
  platform: PlatformAdapter;
  disabled?: boolean;
  onTranscript: (text: string, isFinal: boolean) => void;
  onStatusMessage: (msg: string | null) => void;
}

export const VoiceInputButton: React.FC<VoiceInputButtonProps> = ({
  platform,
  disabled,
  onTranscript,
  onStatusMessage,
}) => {
  const [listening, setListening] = useState(false);
  const handleRef = useRef<SpeechSessionHandle | null>(null);

  useEffect(() => {
    return () => {
      handleRef.current?.stop();
    };
  }, []);

  const toggleVoice = () => {
    if (listening) {
      handleRef.current?.stop();
      handleRef.current = null;
      setListening(false);
      onStatusMessage(null);
      return;
    }

    onStatusMessage(null);
    if (!platform.isSpeechSupported()) {
      onStatusMessage('当前浏览器暂不支持语音转文字，已自动回退为文字与快捷选项输入。');
      return;
    }

    setListening(true);
    onStatusMessage('正在聆听中文语音，请直接说话，完成后再点一次停止…');
    handleRef.current = platform.startSpeechRecognition({
      onResult(transcript, isFinal) {
        onTranscript(transcript, isFinal);
        if (isFinal) {
          onStatusMessage('语音已转为文字，请确认后点击发送。');
        }
      },
      onError(userMessage) {
        setListening(false);
        handleRef.current = null;
        onStatusMessage(userMessage);
      },
      onEnd() {
        setListening(false);
        handleRef.current = null;
      },
    });
  };

  return (
    <button
      type="button"
      className={`voice-btn ${listening ? 'voice-btn--active' : ''}`}
      onClick={toggleVoice}
      disabled={disabled}
      aria-pressed={listening}
      aria-label={listening ? '停止语音输入' : '语音转文字输入'}
      data-testid="voice-input-btn"
    >
      <span aria-hidden="true">{listening ? '●' : '🎙'}</span>
      <span>{listening ? '录音中' : '语音'}</span>
    </button>
  );
};
