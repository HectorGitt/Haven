import { useEffect, useState } from 'react';
import { Square, Volume2 } from 'lucide-react';
import { speakText, stopSpeaking } from '../services/cloud';

interface Props {
  text: string;
  label?: string;
  languageCode?: string;
}

/**
 * Reads text aloud: Cloud Text-to-Speech with signal, the phone's own voice without.
 * For farmers who would rather hear the verdict than read it.
 */
export function SpeakButton({ text, label = 'Read aloud', languageCode }: Props) {
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => () => stopSpeaking(), []);

  return (
    <button
      type="button"
      className={`speak-btn ${speaking ? 'is-speaking' : ''}`}
      aria-label={speaking ? 'Stop reading' : label}
      title={speaking ? 'Stop reading' : label}
      onClick={async () => {
        if (speaking) {
          stopSpeaking();
          setSpeaking(false);
          return;
        }
        setSpeaking(true);
        try {
          await speakText(text, languageCode);
        } finally {
          setSpeaking(false);
        }
      }}
    >
      {speaking ? <Square size={14} /> : <Volume2 size={17} />}
    </button>
  );
}
