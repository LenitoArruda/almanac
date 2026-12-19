import { useCallback, useEffect, useState } from "react";
import "@/components/personal-ai/personal-ai.css";
import { Composer } from "@/components/personal-ai/composer";
import { MessageList } from "@/components/personal-ai/message-list";
import { SidePanel } from "@/components/personal-ai/side-panel";
import { usePersonalAiChat } from "@/components/personal-ai/use-personal-ai-chat";
import { useVoiceRecorder } from "@/components/personal-ai/use-voice-recorder";
import { ApiError } from "@/lib/api/client";
import { getPersonalAiStatus } from "@/lib/api/personal-ai";

type Availability =
  | { state: "loading" }
  | { state: "available" }
  | { state: "unavailable" }
  | { state: "error"; message: string };

/** /personal-ai: a standalone product surface, outside the console shell (spec 042). */
export function PersonalAiPage() {
  const [availability, setAvailability] = useState<Availability>({
    state: "loading",
  });

  const check = useCallback(() => {
    getPersonalAiStatus().then(
      (status) =>
        setAvailability({
          state: status.available ? "available" : "unavailable",
        }),
      (error: unknown) =>
        setAvailability({
          state: "error",
          message:
            error instanceof ApiError
              ? error.message
              : "Could not check availability.",
        }),
    );
  }, []);
  useEffect(() => {
    check();
  }, [check]);

  const retry = () => {
    setAvailability({ state: "loading" });
    check();
  };

  useEffect(() => {
    const previous = document.title;
    document.title = "Personal AI";
    return () => {
      document.title = previous;
    };
  }, []);

  return (
    <div className="pai-root">
      {availability.state === "loading" && (
        <div className="pai-center" role="status" aria-label="Loading">
          <span className="pai-spinner" aria-hidden="true" />
          <div className="pai-skeleton" aria-hidden="true" />
        </div>
      )}
      {availability.state === "unavailable" && (
        <div className="pai-center">
          <h1 className="pai-serif pai-h1">
            Personal AI is not available for this account
          </h1>
          <p className="pai-note">
            Ask the person who runs this workspace to enable it for you.
          </p>
        </div>
      )}
      {availability.state === "error" && (
        <div className="pai-center" role="alert">
          <h1 className="pai-serif pai-h1">Could not reach Personal AI</h1>
          <p className="pai-note">{availability.message}</p>
          <button type="button" className="pai-chip" onClick={retry}>
            Try again
          </button>
        </div>
      )}
      {availability.state === "available" && <Conversation />}
    </div>
  );
}

function Conversation() {
  const chat = usePersonalAiChat();
  const [panelOpen, setPanelOpen] = useState(false);

  const recorder = useVoiceRecorder({
    onAutoStop: (recording) => void chat.sendVoice(recording),
  });

  const busy = chat.phase !== "idle";
  const statusText =
    chat.phase === "transcribing"
      ? "Transcribing your message"
      : chat.phase === "playing"
        ? "Playing the reply"
        : chat.phase === "streaming"
          ? "Answering"
          : "";

  const finishRecording = async () => {
    const recording = await recorder.finish();
    if (recording) await chat.sendVoice(recording);
  };

  const hasMessages = chat.messages.length > 0;

  return (
    <div className="pai-app">
      <header className="pai-header">
        <span className="pai-brand pai-serif">
          <span className="pai-brand-mark" aria-hidden="true" />
          Personal AI
        </span>
        <nav className="pai-header-actions" aria-label="Conversation">
          <button
            type="button"
            className="pai-chip"
            onClick={chat.reset}
            disabled={!hasMessages && !busy}
          >
            New conversation
          </button>
          <button
            type="button"
            className="pai-chip"
            aria-expanded={panelOpen}
            onClick={() => setPanelOpen((open) => !open)}
          >
            Memory
          </button>
        </nav>
      </header>
      <div className="pai-body">
        <main className="pai-main">
          <div className="pai-scroll">
            {hasMessages ? (
              <MessageList
                messages={chat.messages}
                playback={chat.playback}
                playingId={chat.playingId}
                onToggleAudio={chat.togglePlayback}
                onReplay={chat.replay}
                onRetry={chat.retry}
              />
            ) : (
              <div className="pai-empty">
                <h1 className="pai-serif pai-hello">What are we working on?</h1>
                <p className="pai-note">
                  Type, or tap the microphone and just talk. I remember what
                  matters.
                </p>
              </div>
            )}
          </div>
          <Composer
            busy={busy}
            recording={recorder.status === "recording"}
            elapsed={recorder.elapsed}
            micError={recorder.error}
            statusText={statusText}
            onSend={(text) => void chat.sendText(text)}
            onStop={chat.stop}
            onMic={() => void recorder.start()}
            onFinishRecording={() => void finishRecording()}
            onCancelRecording={recorder.cancel}
          />
        </main>
        {panelOpen && <SidePanel onClose={() => setPanelOpen(false)} />}
      </div>
    </div>
  );
}
