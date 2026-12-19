import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderApp } from "@/test/render";
import { API, server } from "@/test/server";

type TestEvent = { type: string; [key: string]: unknown };

const encoder = new TextEncoder();

function frame(event: TestEvent): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

function sse(events: TestEvent[]): Response {
  return new HttpResponse(events.map(frame).join(""), {
    headers: { "Content-Type": "text/event-stream" },
  });
}

/** A stream that sends `first` and then stays open until the client aborts. */
function openStream(first: TestEvent[]): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(first.map(frame).join("")));
    },
  });
  return new HttpResponse(stream, {
    headers: { "Content-Type": "text/event-stream" },
  });
}

const available = () =>
  http.get(`${API}/personal-ai/status`, () =>
    HttpResponse.json({ available: true }),
  );

// --- browser API fakes -------------------------------------------------------

class FakeAudio {
  static instances: FakeAudio[] = [];
  static blocked = false;
  src: string;
  paused = true;
  ended = false;
  listeners = new Map<string, (() => void)[]>();
  play = vi.fn(() => {
    if (FakeAudio.blocked) {
      return Promise.reject(new DOMException("blocked", "NotAllowedError"));
    }
    this.paused = false;
    this.emit("play");
    return Promise.resolve();
  });
  pause = vi.fn(() => {
    this.paused = true;
    this.emit("pause");
  });
  constructor(src: string) {
    this.src = src;
    FakeAudio.instances.push(this);
  }
  addEventListener(name: string, fn: () => void) {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), fn]);
  }
  emit(name: string) {
    this.listeners.get(name)?.forEach((fn) => fn());
  }
  finish() {
    this.ended = true;
    this.paused = true;
    this.emit("ended");
  }
}

class FakeRecorder {
  static last: FakeRecorder | null = null;
  state: "inactive" | "recording" = "inactive";
  mimeType = "audio/webm";
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor() {
    FakeRecorder.last = this;
  }
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({
      data: new Blob(["voice"], { type: "audio/webm" }),
    });
    this.onstop?.();
  }
}

const trackStop = vi.fn();

function allowMicrophone() {
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: trackStop }],
      }),
    },
  });
}

function denyMicrophone(name = "NotAllowedError") {
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: vi.fn().mockRejectedValue(new DOMException("no", name)),
    },
  });
}

beforeEach(() => {
  FakeAudio.instances = [];
  FakeAudio.blocked = false;
  FakeRecorder.last = null;
  trackStop.mockClear();
  vi.stubGlobal("Audio", FakeAudio);
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  allowMicrophone();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function typeAndSend(
  user: ReturnType<typeof renderApp>["user"],
  text: string,
) {
  await user.type(
    await screen.findByRole("textbox", { name: "Message" }),
    text,
  );
  await user.click(screen.getByRole("button", { name: "Send" }));
}

describe("personal ai page (spec 042)", () => {
  it("shows the not-available screen, without a chat (CA2)", async () => {
    server.use(
      http.get(`${API}/personal-ai/status`, () =>
        HttpResponse.json({ available: false }),
      ),
    );
    renderApp("/personal-ai");
    expect(
      await screen.findByText("Personal AI is not available for this account"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Message" })).toBeNull();
  });

  it("treats a 404 on status as not available (CA2)", async () => {
    server.use(
      http.get(`${API}/personal-ai/status`, () =>
        HttpResponse.json(
          { statusCode: 404, message: "Not Found" },
          { status: 404 },
        ),
      ),
    );
    renderApp("/personal-ai");
    expect(
      await screen.findByText("Personal AI is not available for this account"),
    ).toBeInTheDocument();
  });

  it("is a standalone screen: no console header, menu or link back (CA1)", async () => {
    server.use(available());
    renderApp("/personal-ai");
    expect(
      await screen.findByRole("textbox", { name: "Message" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull();
    expect(screen.queryByRole("banner", { name: /almanac/i })).toBeNull();
    expect(document.querySelector(".pai-root")).not.toBeNull();
  });

  it("keeps Send disabled for empty or whitespace input (CA3)", async () => {
    server.use(available());
    const { user } = renderApp("/personal-ai");
    const box = await screen.findByRole("textbox", { name: "Message" });
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    await user.type(box, "   ");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    await user.type(box, "hi");
    expect(screen.getByRole("button", { name: "Send" })).toBeEnabled();
  });

  it("streams a text answer and never plays audio; sends the history next (CA3, CA15)", async () => {
    const bodies: { input: string; history?: unknown[] }[] = [];
    server.use(
      available(),
      http.post(`${API}/personal-ai/messages`, async ({ request }) => {
        bodies.push((await request.json()) as (typeof bodies)[number]);
        return sse([
          { type: "thinking" },
          { type: "chunk", text: "Hello " },
          { type: "chunk", text: "there.\nSecond line." },
          { type: "done" },
        ]);
      }),
    );
    const { user } = renderApp("/personal-ai");
    await typeAndSend(user, "Hi");
    expect(await screen.findByText(/Hello there\./)).toBeInTheDocument();
    expect(screen.getByText("Hi")).toBeInTheDocument();
    expect(FakeAudio.instances).toHaveLength(0);
    expect(bodies[0]).toEqual({ input: "Hi" });

    await typeAndSend(user, "And now?");
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]!.history).toEqual([
      { role: "user", content: "Hi" },
      { role: "assistant", content: "Hello there.\nSecond line." },
    ]);
  });

  it("sends with Enter and keeps Shift+Enter for a new line (CA3)", async () => {
    let sent = 0;
    server.use(
      available(),
      http.post(`${API}/personal-ai/messages`, () => {
        sent += 1;
        return sse([{ type: "chunk", text: "ok" }, { type: "done" }]);
      }),
    );
    const { user } = renderApp("/personal-ai");
    const box = await screen.findByRole("textbox", { name: "Message" });
    await user.type(box, "line one{Shift>}{Enter}{/Shift}line two");
    expect(sent).toBe(0);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(sent).toBe(1));
  });

  it("shows an error event in the conversation and lets the user retry (CA3)", async () => {
    let calls = 0;
    server.use(
      available(),
      http.post(`${API}/personal-ai/messages`, () => {
        calls += 1;
        return calls === 1
          ? sse([
              {
                type: "error",
                code: "run_failed",
                message: "Something broke.",
              },
              { type: "done" },
            ])
          : sse([{ type: "chunk", text: "Recovered." }, { type: "done" }]);
      }),
    );
    const { user } = renderApp("/personal-ai");
    await typeAndSend(user, "Try");
    expect(await screen.findByText("Something broke.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Recovered.")).toBeInTheDocument();
    expect(screen.queryByText("Something broke.")).toBeNull();
    expect(screen.getAllByText("Try")).toHaveLength(1);
  });

  it("stops a response in progress and marks it as interrupted (CA16)", async () => {
    server.use(
      available(),
      http.post(`${API}/personal-ai/messages`, () =>
        openStream([{ type: "chunk", text: "Partial answer" }]),
      ),
    );
    const { user } = renderApp("/personal-ai");
    await typeAndSend(user, "Long one");
    expect(await screen.findByText("Partial answer")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Message" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByText("interrupted")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: "Message" })).toBeEnabled(),
    );
    expect(screen.getByText("Partial answer")).toBeInTheDocument();
  });

  it("clears the screen with New conversation (CA3)", async () => {
    server.use(
      available(),
      http.post(`${API}/personal-ai/messages`, () =>
        sse([{ type: "chunk", text: "Answer" }, { type: "done" }]),
      ),
    );
    const { user } = renderApp("/personal-ai");
    await typeAndSend(user, "Question");
    await screen.findByText("Answer");
    await user.click(screen.getByRole("button", { name: "New conversation" }));
    expect(screen.queryByText("Answer")).toBeNull();
    expect(screen.queryByText("Question")).toBeNull();
  });

  describe("voice", () => {
    const voiceReply = {
      transcript: "what is on my list",
      text: "You have three items.",
      audio: "QUJD",
      mime: "audio/mpeg",
    };

    async function record(user: ReturnType<typeof renderApp>["user"]) {
      await user.click(
        await screen.findByRole("button", { name: "Record voice message" }),
      );
      await screen.findByText("Recording");
      expect(screen.getByLabelText("Elapsed time")).toHaveTextContent("00:00");
      await user.click(screen.getByRole("button", { name: "Stop and send" }));
    }

    it("records, sends multipart, shows transcript and text, and plays the reply (CA17, CA18)", async () => {
      // jsdom's FormData is not parseable by the fetch interceptor, so the
      // multipart body is inspected on the way out.
      let form: FormData | null = null;
      const realFetch = globalThis.fetch;
      vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
        if (String(input).endsWith("/personal-ai/voice")) {
          form = init?.body as FormData;
          return Promise.resolve(Response.json(voiceReply));
        }
        return realFetch(input, init);
      });
      server.use(available());
      const { user } = renderApp("/personal-ai");
      await record(user);
      expect(
        await screen.findByText("You have three items."),
      ).toBeInTheDocument();
      expect(screen.getByText("what is on my list")).toBeInTheDocument();
      expect(screen.getByText("Voice message")).toBeInTheDocument();
      const sent = form as FormData | null;
      const file = sent?.get("audio");
      expect(file).toBeInstanceOf(Blob);
      expect((file as File).name).toBe("voice.webm");
      expect(Number(sent?.get("durationSeconds"))).toBeGreaterThanOrEqual(1);
      expect(sent?.has("history")).toBe(false);
      expect(FakeAudio.instances).toHaveLength(1);
      expect(FakeAudio.instances[0]!.src).toBe("data:audio/mpeg;base64,QUJD");
      expect(FakeAudio.instances[0]!.play).toHaveBeenCalled();
      expect(trackStop).toHaveBeenCalled();
      // Playing: the composer is locked and Stop is offered.
      expect(screen.getByRole("textbox", { name: "Message" })).toBeDisabled();
      const group = screen.getByRole("group", { name: "Voice reply" });
      await user.click(within(group).getByRole("button", { name: "Pause" }));
      expect(FakeAudio.instances[0]!.pause).toHaveBeenCalled();
      expect(
        within(group).getByRole("button", { name: "Resume" }),
      ).toBeInTheDocument();
    });

    it("cancel discards the recording without sending (CA17)", async () => {
      let sent = false;
      server.use(
        available(),
        http.post(`${API}/personal-ai/voice`, () => {
          sent = true;
          return HttpResponse.json(voiceReply);
        }),
      );
      const { user } = renderApp("/personal-ai");
      await user.click(
        await screen.findByRole("button", { name: "Record voice message" }),
      );
      await user.click(await screen.findByRole("button", { name: "Cancel" }));
      expect(
        await screen.findByRole("textbox", { name: "Message" }),
      ).toBeInTheDocument();
      expect(sent).toBe(false);
      expect(trackStop).toHaveBeenCalled();
    });

    it("shows a Play button when autoplay is blocked (CA18)", async () => {
      FakeAudio.blocked = true;
      server.use(
        available(),
        http.post(`${API}/personal-ai/voice`, () =>
          HttpResponse.json(voiceReply),
        ),
      );
      const { user } = renderApp("/personal-ai");
      await record(user);
      expect(await screen.findByText(/blocked autoplay/)).toBeInTheDocument();
      FakeAudio.blocked = false;
      await user.click(screen.getByRole("button", { name: "Play" }));
      await waitFor(() =>
        expect(FakeAudio.instances.at(-1)!.paused).toBe(false),
      );
    });

    it("shows the text with a note when there is no audio (CA18)", async () => {
      server.use(
        available(),
        http.post(`${API}/personal-ai/voice`, () =>
          HttpResponse.json({ ...voiceReply, audio: null, mime: null }),
        ),
      );
      const { user } = renderApp("/personal-ai");
      await record(user);
      expect(
        await screen.findByText("You have three items."),
      ).toBeInTheDocument();
      expect(screen.getByText("Voice reply unavailable")).toBeInTheDocument();
      expect(FakeAudio.instances).toHaveLength(0);
    });

    it("shows the API message for a voice error (CA18)", async () => {
      server.use(
        available(),
        http.post(`${API}/personal-ai/voice`, () =>
          HttpResponse.json(
            {
              statusCode: 422,
              code: "no_speech",
              message: "I could not hear any speech.",
            },
            { status: 422 },
          ),
        ),
      );
      const { user } = renderApp("/personal-ai");
      await record(user);
      expect(
        await screen.findByText("I could not hear any speech."),
      ).toBeInTheDocument();
      expect(screen.getByRole("textbox", { name: "Message" })).toBeEnabled();
    });

    it("explains a denied microphone and keeps the text composer working (CA17)", async () => {
      denyMicrophone();
      server.use(
        available(),
        http.post(`${API}/personal-ai/messages`, () =>
          sse([{ type: "chunk", text: "Typed answer" }, { type: "done" }]),
        ),
      );
      const { user } = renderApp("/personal-ai");
      await user.click(
        await screen.findByRole("button", { name: "Record voice message" }),
      );
      expect(
        await screen.findByText(
          /Allow microphone access in the browser address bar/,
        ),
      ).toBeInTheDocument();
      await typeAndSend(user, "Hello");
      expect(await screen.findByText("Typed answer")).toBeInTheDocument();
    });

    it("explains a missing microphone (CA17)", async () => {
      denyMicrophone("NotFoundError");
      server.use(available());
      const { user } = renderApp("/personal-ai");
      await user.click(
        await screen.findByRole("button", { name: "Record voice message" }),
      );
      expect(
        await screen.findByText(/No microphone was found/),
      ).toBeInTheDocument();
    });

    it("explains an unsupported browser (CA17)", async () => {
      vi.stubGlobal("MediaRecorder", undefined);
      server.use(available());
      const { user } = renderApp("/personal-ai");
      await user.click(
        await screen.findByRole("button", { name: "Record voice message" }),
      );
      expect(
        await screen.findByText(/not supported in this browser/),
      ).toBeInTheDocument();
    });
  });

  describe("panels", () => {
    const memory = {
      id: "mem-1",
      category: "preference",
      content: "Prefers short answers",
      origin: "agent",
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-02T10:00:00.000Z",
    };

    it("lists, edits and deletes memories, confirming the delete (CA21)", async () => {
      let patched: unknown = null;
      let deleted = false;
      server.use(
        available(),
        http.get(`${API}/personal-ai/memories`, () =>
          HttpResponse.json({ memories: [memory] }),
        ),
        http.patch(`${API}/personal-ai/memories/mem-1`, async ({ request }) => {
          patched = await request.json();
          return HttpResponse.json({
            ...memory,
            content: "Prefers detailed answers",
          });
        }),
        http.delete(`${API}/personal-ai/memories/mem-1`, () => {
          deleted = true;
          return new HttpResponse(null, { status: 204 });
        }),
      );
      const { user } = renderApp("/personal-ai");
      await user.click(await screen.findByRole("button", { name: "Memory" }));
      expect(
        await screen.findByText("Prefers short answers"),
      ).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Edit" }));
      const area = screen.getByRole("textbox", { name: "Memory text" });
      await user.clear(area);
      await user.type(area, "Prefers detailed answers");
      await user.click(screen.getByRole("button", { name: "Save" }));
      expect(
        await screen.findByText("Prefers detailed answers"),
      ).toBeInTheDocument();
      expect(patched).toEqual({ content: "Prefers detailed answers" });

      await user.click(screen.getByRole("button", { name: "Delete" }));
      expect(deleted).toBe(false);
      await user.click(screen.getByRole("button", { name: "Keep" }));
      await user.click(screen.getByRole("button", { name: "Delete" }));
      await user.click(screen.getByRole("button", { name: "Yes, delete" }));
      await waitFor(() => expect(deleted).toBe(true));
      expect(
        await screen.findByText(/Nothing remembered yet/),
      ).toBeInTheDocument();
    });

    it("shows an error state for memories (CA21)", async () => {
      server.use(
        available(),
        http.get(`${API}/personal-ai/memories`, () =>
          HttpResponse.json({ statusCode: 500, message: "x" }, { status: 500 }),
        ),
      );
      const { user } = renderApp("/personal-ai");
      await user.click(await screen.findByRole("button", { name: "Memory" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(/problem/);
    });

    it("lists the audit log with kind, outcome and summary (CA22)", async () => {
      server.use(
        available(),
        http.get(`${API}/personal-ai/audit`, () =>
          HttpResponse.json({
            entries: [
              {
                id: "a1",
                kind: "sql_query",
                outcome: "denied",
                summary: "Blocked a read of the accounts table",
                createdAt: "2026-12-03T09:00:00.000Z",
              },
            ],
          }),
        ),
        http.get(`${API}/personal-ai/memories`, () =>
          HttpResponse.json({ memories: [] }),
        ),
      );
      const { user } = renderApp("/personal-ai");
      await user.click(await screen.findByRole("button", { name: "Memory" }));
      await user.click(
        await screen.findByRole("tab", { name: "Activity log" }),
      );
      expect(
        await screen.findByText("Blocked a read of the accounts table"),
      ).toBeInTheDocument();
      expect(screen.getByText("Sql query")).toBeInTheDocument();
      expect(screen.getByText("denied")).toBeInTheDocument();
    });
  });

  it("sends a signed-out visitor to the login page (CA1)", async () => {
    server.use(
      http.get(`${API}/auth/me`, () =>
        HttpResponse.json({ statusCode: 401, message: "no" }, { status: 401 }),
      ),
    );
    const { router } = renderApp("/personal-ai", { session: "probe" });
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
  });
});
