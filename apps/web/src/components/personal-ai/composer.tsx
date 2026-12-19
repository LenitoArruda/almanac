import { useRef, useState, type KeyboardEvent } from "react";
import { formatElapsed } from "./use-voice-recorder";

type Props = {
  busy: boolean;
  recording: boolean;
  elapsed: number;
  micError: string | null;
  onSend: (text: string) => void;
  onStop: () => void;
  onMic: () => void;
  onFinishRecording: () => void;
  onCancelRecording: () => void;
  statusText: string;
};

export function Composer({
  busy,
  recording,
  elapsed,
  micError,
  onSend,
  onStop,
  onMic,
  onFinishRecording,
  onCancelRecording,
  statusText,
}: Props) {
  const [value, setValue] = useState("");
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const canSend = value.trim() !== "" && !busy && !recording;

  const submit = () => {
    if (!canSend) return;
    onSend(value);
    setValue("");
    areaRef.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <div className="pai-dock">
      <div className="pai-sr" role="status" aria-live="polite">
        {recording ? "Recording started" : statusText}
      </div>
      {micError && (
        <p className="pai-mic-error" role="alert">
          {micError}
        </p>
      )}
      {recording ? (
        <div className="pai-recording">
          <span className="pai-rec-dot" aria-hidden="true" />
          <span className="pai-rec-label">Recording</span>
          <span className="pai-rec-time" aria-label="Elapsed time">
            {formatElapsed(elapsed)}
          </span>
          <div className="pai-rec-actions">
            <button
              type="button"
              className="pai-chip"
              onClick={onCancelRecording}
            >
              Cancel
            </button>
            <button
              type="button"
              className="pai-chip pai-chip-amber"
              onClick={onFinishRecording}
            >
              Stop and send
            </button>
          </div>
        </div>
      ) : (
        <form
          className="pai-form"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <textarea
            ref={areaRef}
            className="pai-input"
            aria-label="Message"
            placeholder="Ask, tell, or teach me something…"
            rows={1}
            value={value}
            disabled={busy}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={onKeyDown}
          />
          <button
            type="button"
            className="pai-round"
            aria-label="Record voice message"
            disabled={busy}
            onClick={onMic}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path
                d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0M12 17v4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          </button>
          {busy ? (
            <button
              type="button"
              className="pai-round pai-round-stop"
              aria-label="Stop"
              onClick={onStop}
            >
              <svg
                viewBox="0 0 24 24"
                width="18"
                height="18"
                aria-hidden="true"
              >
                <rect
                  x="6"
                  y="6"
                  width="12"
                  height="12"
                  rx="2"
                  fill="currentColor"
                />
              </svg>
            </button>
          ) : (
            <button
              type="submit"
              className="pai-round pai-round-send"
              aria-label="Send"
              disabled={!canSend}
            >
              <svg
                viewBox="0 0 24 24"
                width="20"
                height="20"
                aria-hidden="true"
              >
                <path
                  d="M12 19V5m0 0-6 6m6-6 6 6"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          )}
        </form>
      )}
    </div>
  );
}
