import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api/client";
import {
  VoiceRequestError,
  sendVoiceMessage,
  streamPersonalAi,
  type PersonalAiTurn,
} from "@/lib/api/personal-ai";
import type { Recording } from "./use-voice-recorder";

export type PersonalAiMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  via: "text" | "voice";
  status: "streaming" | "done" | "interrupted" | "error";
  /** Streaming started but no text yet. */
  thinking?: boolean;
  /** Data URL of the spoken reply, when there is one. */
  audioSrc?: string;
  /** A voice answer without audio ("Voice reply unavailable"). */
  voiceUnavailable?: boolean;
  /** The text that failed, so a retry can resend it. */
  retryInput?: string;
};

/** What the assistant is doing now; anything but `idle` locks the composer. */
export type Phase = "idle" | "streaming" | "transcribing" | "playing";
export type Playback = "idle" | "playing" | "paused" | "blocked";

let counter = 0;
const nextId = () => `m${(counter += 1)}`;

const SEND_FAILED = "The message could not be sent. Try again.";

function isAbort(error: unknown, signal: AbortSignal): boolean {
  return (
    signal.aborted || (error instanceof Error && error.name === "AbortError")
  );
}

function toHistory(messages: PersonalAiMessage[]): PersonalAiTurn[] {
  return messages
    .filter(
      (m) =>
        (m.status === "done" || m.status === "interrupted") &&
        m.content.trim() !== "",
    )
    .map((m) => ({ role: m.role, content: m.content }));
}

/** State of the Personal AI conversation: history lives only here (on screen). */
export function usePersonalAiChat() {
  const [messages, setMessages] = useState<PersonalAiMessage[]>([]);
  const [phase, setPhase] = useState<Phase>("idle");
  const [playback, setPlayback] = useState<Playback>("idle");
  const [playingId, setPlayingId] = useState<string | null>(null);

  const messagesRef = useRef(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  const abortRef = useRef<AbortController | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeAssistantRef = useRef<string | null>(null);
  const generationRef = useRef(0);

  const patch = useCallback(
    (id: string, change: Partial<PersonalAiMessage>) =>
      setMessages((all) =>
        all.map((m) => (m.id === id ? { ...m, ...change } : m)),
      ),
    [],
  );

  const disposeAudio = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audioRef.current = null;
    }
    setPlayback("idle");
    setPlayingId(null);
  }, []);

  const playAudio = useCallback(
    async (id: string, src: string, markBusy: boolean) => {
      disposeAudio();
      const audio = new Audio(src);
      audioRef.current = audio;
      setPlayingId(id);
      audio.addEventListener("ended", () => {
        if (audioRef.current !== audio) return;
        setPlayback("idle");
        setPhase((p) => (p === "playing" ? "idle" : p));
      });
      audio.addEventListener("pause", () => {
        if (audioRef.current !== audio || audio.ended) return;
        setPlayback((p) => (p === "playing" ? "paused" : p));
      });
      audio.addEventListener("play", () => {
        if (audioRef.current === audio) setPlayback("playing");
      });
      try {
        await audio.play();
        setPlayback("playing");
        if (markBusy) setPhase("playing");
      } catch {
        // Autoplay blocked: the on-screen Play button starts it.
        setPlayback("blocked");
        setPhase((p) => (p === "playing" ? "idle" : p));
      }
    },
    [disposeAudio],
  );

  const togglePlayback = useCallback(
    (id: string, src: string) => {
      const audio = audioRef.current;
      if (audio && playingId === id && !audio.ended) {
        if (audio.paused) void audio.play().catch(() => setPlayback("blocked"));
        else audio.pause();
        return;
      }
      void playAudio(id, src, false);
    },
    [playAudio, playingId],
  );

  const replay = useCallback(
    (id: string, src: string) => {
      void playAudio(id, src, false);
    },
    [playAudio],
  );

  const sendText = useCallback(
    async (rawInput: string) => {
      const input = rawInput.trim();
      if (!input || phase !== "idle") return;
      disposeAudio();
      const history = toHistory(messagesRef.current);
      const assistantId = nextId();
      activeAssistantRef.current = assistantId;
      setMessages((all) => [
        ...all,
        {
          id: nextId(),
          role: "user",
          content: input,
          via: "text",
          status: "done",
        },
        {
          id: assistantId,
          role: "assistant",
          content: "",
          via: "text",
          status: "streaming",
          thinking: true,
        },
      ]);
      setPhase("streaming");
      const controller = new AbortController();
      abortRef.current = controller;
      let failed = false;
      const fail = (message: string) => {
        failed = true;
        patch(assistantId, {
          status: "error",
          thinking: false,
          content: message,
          retryInput: input,
        });
      };
      try {
        await streamPersonalAi(
          { input, history: history.length > 0 ? history : undefined },
          (event) => {
            if (event.type === "chunk") {
              setMessages((all) =>
                all.map((m) =>
                  m.id === assistantId
                    ? { ...m, content: m.content + event.text, thinking: false }
                    : m,
                ),
              );
            } else if (event.type === "error") {
              fail(event.message);
            }
          },
          controller.signal,
        );
        if (!failed) patch(assistantId, { status: "done", thinking: false });
      } catch (error) {
        if (isAbort(error, controller.signal)) {
          patch(assistantId, { status: "interrupted", thinking: false });
        } else {
          fail(error instanceof ApiError ? error.message : SEND_FAILED);
        }
      } finally {
        abortRef.current = null;
        activeAssistantRef.current = null;
        setPhase("idle");
      }
    },
    [disposeAudio, patch, phase],
  );

  const sendVoice = useCallback(
    async (recording: Recording) => {
      if (phase !== "idle") return;
      disposeAudio();
      const history = toHistory(messagesRef.current);
      const userId = nextId();
      setMessages((all) => [
        ...all,
        {
          id: userId,
          role: "user",
          content: "",
          via: "voice",
          status: "streaming",
        },
      ]);
      setPhase("transcribing");
      const controller = new AbortController();
      abortRef.current = controller;
      const generation = generationRef.current;
      try {
        const reply = await sendVoiceMessage(
          {
            audio: recording.blob,
            durationSeconds: recording.durationSeconds,
            history: history.length > 0 ? history : undefined,
          },
          controller.signal,
        );
        const id = nextId();
        const audioSrc =
          reply.audio && reply.mime
            ? `data:${reply.mime};base64,${reply.audio}`
            : undefined;
        setMessages((all) => [
          ...all.map((m) =>
            m.id === userId
              ? { ...m, content: reply.transcript, status: "done" as const }
              : m,
          ),
          {
            id,
            role: "assistant",
            content: reply.text,
            via: "voice",
            status: "done",
            audioSrc,
            voiceUnavailable: !audioSrc,
          },
        ]);
        if (audioSrc) {
          activeAssistantRef.current = id;
          abortRef.current = null;
          await playAudio(id, audioSrc, true);
        } else {
          setPhase("idle");
        }
      } catch (error) {
        abortRef.current = null;
        if (generation !== generationRef.current) return;
        if (isAbort(error, controller.signal)) {
          // Cancelled while transcribing: nothing was answered.
          setMessages((all) => all.filter((m) => m.id !== userId));
          setMessages((all) => [
            ...all,
            {
              id: nextId(),
              role: "assistant",
              content: "",
              via: "voice",
              status: "interrupted",
            },
          ]);
        } else {
          const message =
            error instanceof VoiceRequestError || error instanceof ApiError
              ? error.message
              : SEND_FAILED;
          setMessages((all) => [
            ...all.filter((m) => m.id !== userId),
            {
              id: nextId(),
              role: "assistant",
              content: message,
              via: "voice",
              status: "error",
            },
          ]);
        }
        setPhase("idle");
      }
    },
    [disposeAudio, phase, playAudio],
  );

  /** Stops what is in progress: the text stream, the voice request or the spoken reply. */
  const stop = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      return;
    }
    if (phase === "playing") {
      const id = activeAssistantRef.current;
      disposeAudio();
      if (id) patch(id, { status: "interrupted" });
      activeAssistantRef.current = null;
      setPhase("idle");
    }
  }, [disposeAudio, patch, phase]);

  const retry = useCallback(
    (messageId: string) => {
      const list = messagesRef.current;
      const index = list.findIndex((m) => m.id === messageId);
      const target = list[index];
      if (!target?.retryInput || phase !== "idle") return;
      const input = target.retryInput;
      // Drop the failed turn (question + error) so it is not sent as history.
      const kept = list.filter((_, i) => i !== index && i !== index - 1);
      setMessages(kept);
      messagesRef.current = kept;
      void sendText(input);
    },
    [phase, sendText],
  );

  const reset = useCallback(() => {
    generationRef.current += 1;
    abortRef.current?.abort();
    disposeAudio();
    setMessages([]);
    setPhase("idle");
  }, [disposeAudio]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      audioRef.current?.pause();
    },
    [],
  );

  return {
    messages,
    phase,
    playback,
    playingId,
    sendText,
    sendVoice,
    stop,
    retry,
    reset,
    togglePlayback,
    replay,
  };
}
