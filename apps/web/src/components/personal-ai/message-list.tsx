import { useEffect, useRef } from "react";
import type { PersonalAiMessage, Playback } from "./use-personal-ai-chat";

type Props = {
  messages: PersonalAiMessage[];
  playback: Playback;
  playingId: string | null;
  onToggleAudio: (id: string, src: string) => void;
  onReplay: (id: string, src: string) => void;
  onRetry: (id: string) => void;
};

export function MessageList({
  messages,
  playback,
  playingId,
  onToggleAudio,
  onReplay,
  onRetry,
}: Props) {
  const endRef = useRef<HTMLDivElement>(null);
  const last = messages[messages.length - 1];
  const tick = `${messages.length}:${last?.content.length ?? 0}:${last?.status ?? ""}`;
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [tick]);

  return (
    <div
      className="pai-log"
      role="log"
      aria-live="polite"
      aria-relevant="additions text"
      aria-label="Conversation"
    >
      {messages.map((m) =>
        m.role === "user" ? (
          <article key={m.id} className="pai-msg pai-msg-user">
            {m.via === "voice" && (
              <span className="pai-voice-tag">Voice message</span>
            )}
            <p className="pai-text">
              {m.content || (m.status === "streaming" ? "Transcribing…" : "")}
            </p>
          </article>
        ) : (
          <article
            key={m.id}
            className={`pai-msg pai-msg-ai${m.status === "error" ? " pai-msg-error" : ""}`}
          >
            {m.thinking && (
              <p className="pai-thinking">
                <span className="pai-dots" aria-hidden="true" />
                Thinking…
              </p>
            )}
            {m.content && <p className="pai-text pai-serif">{m.content}</p>}
            {m.status === "error" && m.retryInput && (
              <button
                type="button"
                className="pai-link"
                onClick={() => onRetry(m.id)}
              >
                Try again
              </button>
            )}
            {m.status === "interrupted" && (
              <p className="pai-note">interrupted</p>
            )}
            {m.voiceUnavailable && (
              <p className="pai-note">Voice reply unavailable</p>
            )}
            {m.audioSrc && (
              <AudioControls
                src={m.audioSrc}
                active={playingId === m.id}
                playback={playback}
                onToggle={() => onToggleAudio(m.id, m.audioSrc!)}
                onReplay={() => onReplay(m.id, m.audioSrc!)}
              />
            )}
          </article>
        ),
      )}
      <div ref={endRef} />
    </div>
  );
}

function AudioControls({
  active,
  playback,
  onToggle,
  onReplay,
}: {
  src: string;
  active: boolean;
  playback: Playback;
  onToggle: () => void;
  onReplay: () => void;
}) {
  const state = active ? playback : "idle";
  const label =
    state === "playing" ? "Pause" : state === "paused" ? "Resume" : "Play";
  return (
    <div className="pai-audio" role="group" aria-label="Voice reply">
      <button
        type="button"
        className="pai-chip pai-chip-amber"
        onClick={onToggle}
      >
        {label}
      </button>
      <button type="button" className="pai-chip" onClick={onReplay}>
        Replay
      </button>
      {state === "blocked" && (
        <span className="pai-note">
          Your browser blocked autoplay. Press Play to listen.
        </span>
      )}
    </div>
  );
}
