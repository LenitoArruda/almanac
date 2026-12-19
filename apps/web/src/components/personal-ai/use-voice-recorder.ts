import { useCallback, useEffect, useRef, useState } from "react";

export const MAX_RECORDING_SECONDS = 120;

export type Recording = { blob: Blob; durationSeconds: number };

export const MIC_DENIED_MESSAGE =
  "Allow microphone access in the browser address bar, or type your message.";
export const MIC_MISSING_MESSAGE =
  "No microphone was found. Connect one, or type your message.";
export const MIC_UNSUPPORTED_MESSAGE =
  "Voice recording is not supported in this browser. Type your message instead.";

export function formatElapsed(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

type Options = {
  /** Called with the recording when the 120 s limit stops it. */
  onAutoStop: (recording: Recording) => void;
};

/** Records the microphone with `MediaRecorder`; the UI shows `status`, `elapsed` and `error`. */
export function useVoiceRecorder({ onAutoStop }: Options) {
  const [status, setStatus] = useState<"idle" | "recording">("idle");
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const onAutoStopRef = useRef(onAutoStop);
  useEffect(() => {
    onAutoStopRef.current = onAutoStop;
  }, [onAutoStop]);

  const release = useCallback(() => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    recorderRef.current = null;
    setStatus("idle");
    setElapsed(0);
  }, []);

  /** Stops and resolves with the recording; `null` when nothing is being recorded. */
  const finish = useCallback((): Promise<Recording | null> => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") {
      release();
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      const seconds = Math.max(
        1,
        Math.round((Date.now() - startedAtRef.current) / 1000),
      );
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        chunksRef.current = [];
        release();
        resolve({
          blob,
          durationSeconds: Math.min(seconds, MAX_RECORDING_SECONDS),
        });
      };
      recorder.stop();
    });
  }, [release]);

  const cancel = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.onstop = null;
      recorder.stop();
    }
    chunksRef.current = [];
    release();
  }, [release]);

  const start = useCallback(async () => {
    setError(null);
    if (
      typeof MediaRecorder === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function"
    ) {
      setError(MIC_UNSUPPORTED_MESSAGE);
      return false;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (cause) {
      const name = cause instanceof DOMException ? cause.name : "";
      setError(
        name === "NotFoundError" || name === "OverconstrainedError"
          ? MIC_MISSING_MESSAGE
          : MIC_DENIED_MESSAGE,
      );
      return false;
    }
    try {
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      streamRef.current = stream;
      recorderRef.current = recorder;
      startedAtRef.current = Date.now();
      recorder.start();
      setElapsed(0);
      setStatus("recording");
      timerRef.current = window.setInterval(() => {
        const seconds = Math.floor((Date.now() - startedAtRef.current) / 1000);
        setElapsed(seconds);
        if (seconds >= MAX_RECORDING_SECONDS) {
          void finish().then((recording) => {
            if (recording) onAutoStopRef.current(recording);
          });
        }
      }, 250);
      return true;
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      setError(MIC_UNSUPPORTED_MESSAGE);
      return false;
    }
  }, [finish]);

  const dismissError = useCallback(() => setError(null), []);

  // Leaving the page releases the microphone.
  useEffect(() => cancel, [cancel]);

  return { status, elapsed, error, start, finish, cancel, dismissError };
}
