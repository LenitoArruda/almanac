import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeRagDocument } from "@/test/factories";
import { renderApp } from "@/test/render";
import { API, server } from "@/test/server";

const userEventNoAccept = () => userEvent.setup({ applyAccept: false });

/**
 * MSW cannot read multipart bodies that carry a File under jsdom (undici reports
 * a content-length mismatch), so page tests swap the upload body for JSON with
 * the file name. The real multipart shape is covered in lib/api/rag.test.ts.
 */
function flattenUploads() {
  const original = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    if (init?.body instanceof FormData) {
      const file = init.body.get("files") as File;
      return original(input, {
        ...init,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: file.name }),
      });
    }
    return original(input, init);
  });
}

beforeEach(() => {
  server.use(http.get(`${API}/agents`, () => HttpResponse.json([])));
});

afterEach(() => {
  vi.restoreAllMocks();
});

const main = () => within(screen.getByRole("main"));

function listDocuments(documents: unknown[]) {
  server.use(
    http.get(`${API}/rag/documents`, () => HttpResponse.json(documents)),
  );
}

describe("RAG menu (CA14)", () => {
  it("has a RAG link that goes to /rag and is highlighted there", async () => {
    listDocuments([]);
    server.use(http.get(`${API}/agents`, () => HttpResponse.json([])));
    const { user, router } = renderApp("/agents");
    const link = screen.getByRole("link", { name: "RAG" });
    expect(link).toHaveAttribute("href", "/rag");
    expect(link).not.toHaveAttribute("aria-current");
    await user.click(link);
    expect(router.state.location.pathname).toBe("/rag");
    expect(screen.getByRole("link", { name: "RAG" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(await main().findByRole("heading", { name: "RAG" })).toBeVisible();
  });

  it("is reachable by keyboard", async () => {
    listDocuments([]);
    server.use(http.get(`${API}/agents`, () => HttpResponse.json([])));
    const { user, router } = renderApp("/agents");
    screen.getByRole("link", { name: "RAG" }).focus();
    await user.keyboard("{Enter}");
    expect(router.state.location.pathname).toBe("/rag");
  });

  it("is in the mobile drawer too", async () => {
    listDocuments([]);
    server.use(http.get(`${API}/agents`, () => HttpResponse.json([])));
    const { user, router } = renderApp("/agents");
    await user.click(screen.getByRole("button", { name: "Open menu" }));
    const drawer = within(screen.getByRole("dialog"));
    await user.click(drawer.getByRole("link", { name: "RAG" }));
    expect(router.state.location.pathname).toBe("/rag");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });
});

describe("RAG page", () => {
  it("shows the volatility notice and the secrets warning", async () => {
    listDocuments([]);
    renderApp("/rag");
    expect(await main().findByText(/Temporary storage/)).toBeInTheDocument();
    expect(
      main().getByText(/lost if it is stopped or restarted/),
    ).toBeVisible();
    expect(main().getByText(/Do not include passwords/)).toBeVisible();
  });

  it("shows loading, then an empty state that explains how to ingest (CA10)", async () => {
    listDocuments([]);
    renderApp("/rag");
    expect(
      main().getByRole("status", { name: "Loading documents" }),
    ).toBeInTheDocument();
    expect(await main().findByText("No documents yet")).toBeInTheDocument();
    expect(main().getByText(/Write a text or upload/)).toBeInTheDocument();
  });

  it("lists documents with name, origin, type, size, chunks and date", async () => {
    listDocuments([
      makeRagDocument({
        name: "Manual.pdf",
        source: "file",
        type: "pdf",
        sizeBytes: 2048,
        chunks: 3,
      }),
      makeRagDocument({
        name: "My note",
        source: "text",
        type: "text",
        sizeBytes: 12,
        chunks: 1,
      }),
    ]);
    renderApp("/rag");
    const manual = (await main().findByText("Manual.pdf")).closest("li");
    expect(manual).toHaveTextContent("File");
    expect(manual).toHaveTextContent("PDF");
    expect(manual).toHaveTextContent("2.0 KB");
    expect(manual).toHaveTextContent("3 chunks");
    expect(manual).toHaveTextContent("Dec 14, 2026");
    const note = main().getByText("My note").closest("li");
    expect(note).toHaveTextContent("Text");
    expect(note).toHaveTextContent("1 chunk");
    expect(note).toHaveTextContent("12 B");
  });

  it("shows the unavailable message with a retry action (CA3)", async () => {
    let calls = 0;
    server.use(
      http.get(`${API}/rag/documents`, () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json(
              {
                statusCode: 503,
                message: "The vector database is not available.",
                dependency: "vector-database",
              },
              { status: 503 },
            )
          : HttpResponse.json([makeRagDocument({ name: "Back online" })]);
      }),
    );
    const { user } = renderApp("/rag");
    const alert = await main().findByRole("alert");
    expect(alert).toHaveTextContent("Documents could not be loaded");
    expect(alert).toHaveTextContent("The vector database is not available.");
    expect(main().getByText(/Temporary storage/)).toBeVisible();
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await main().findByText("Back online")).toBeInTheDocument();
  });

  it("shows an empty list after the database restarted (CA11)", async () => {
    listDocuments([makeRagDocument({ name: "Before restart" })]);
    const { user } = renderApp("/rag");
    expect(await main().findByText("Before restart")).toBeInTheDocument();
    server.use(
      http.post(`${API}/rag/texts`, () => HttpResponse.json(makeRagDocument())),
    );
    listDocuments([]);
    await user.type(main().getByLabelText("Text"), "again");
    await user.click(main().getByRole("button", { name: "Ingest text" }));
    expect(await main().findByText("No documents yet")).toBeInTheDocument();
  });
});

describe("text ingestion (CA4, CA5)", () => {
  it("keeps the button disabled for empty or blank text", async () => {
    listDocuments([]);
    const { user } = renderApp("/rag");
    const button = await main().findByRole("button", { name: "Ingest text" });
    expect(button).toBeDisabled();
    await user.type(main().getByLabelText("Text"), "   ");
    expect(button).toBeDisabled();
    await user.type(main().getByLabelText("Text"), "hello");
    expect(button).toBeEnabled();
  });

  it("blocks text above the limit with an explanation", async () => {
    listDocuments([]);
    const { user } = renderApp("/rag");
    const field = await main().findByLabelText("Text");
    await user.click(field);
    await user.paste("a".repeat(100_001));
    expect(main().getByRole("alert")).toHaveTextContent(
      "at most 100,000 characters",
    );
    expect(main().getByRole("button", { name: "Ingest text" })).toBeDisabled();
  });

  it("sends title and text, clears the form and refreshes the list", async () => {
    const created = makeRagDocument({
      name: "Meeting notes",
      source: "text",
      type: "text",
    });
    let documents: unknown[] = [];
    let sent: unknown;
    server.use(
      http.get(`${API}/rag/documents`, () => HttpResponse.json(documents)),
      http.post(`${API}/rag/texts`, async ({ request }) => {
        sent = await request.json();
        documents = [created];
        return HttpResponse.json(created, { status: 201 });
      }),
    );
    const { user } = renderApp("/rag");
    await main().findByText("No documents yet");
    await user.type(main().getByLabelText("Title (optional)"), "Meeting notes");
    await user.type(main().getByLabelText("Text"), "Decisions taken today");
    await user.click(main().getByRole("button", { name: "Ingest text" }));

    expect(
      await main().findByRole("heading", { level: 2, name: "Documents" }),
    ).toBeVisible();
    await waitFor(() =>
      expect(
        main().getByText("Meeting notes", { selector: "p" }),
      ).toBeInTheDocument(),
    );
    expect(sent).toEqual({
      title: "Meeting notes",
      text: "Decisions taken today",
    });
    expect(main().getByLabelText("Text")).toHaveValue("");
    expect(main().getByLabelText("Title (optional)")).toHaveValue("");
  });

  it("omits the title when it is blank", async () => {
    let sent: unknown;
    listDocuments([]);
    server.use(
      http.post(`${API}/rag/texts`, async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json(makeRagDocument(), { status: 201 });
      }),
    );
    const { user } = renderApp("/rag");
    await user.type(await main().findByLabelText("Text"), "body");
    await user.click(main().getByRole("button", { name: "Ingest text" }));
    await waitFor(() => expect(sent).toEqual({ text: "body" }));
  });

  it("shows the server reason and keeps the text when ingestion fails (CA9)", async () => {
    listDocuments([]);
    server.use(
      http.post(`${API}/rag/texts`, () =>
        HttpResponse.json(
          {
            statusCode: 503,
            message: "The embeddings provider is not configured.",
            dependency: "embeddings",
          },
          { status: 503 },
        ),
      ),
    );
    const { user } = renderApp("/rag");
    await user.type(await main().findByLabelText("Text"), "keep me");
    await user.click(main().getByRole("button", { name: "Ingest text" }));
    expect(await main().findByRole("alert")).toHaveTextContent(
      "The embeddings provider is not configured.",
    );
    expect(main().getByLabelText("Text")).toHaveValue("keep me");
    expect(main().getByRole("button", { name: "Ingest text" })).toBeEnabled();
  });

  it("disables the button while ingesting", async () => {
    listDocuments([]);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.post(`${API}/rag/texts`, async () => {
        await gate;
        return HttpResponse.json(makeRagDocument(), { status: 201 });
      }),
    );
    const { user } = renderApp("/rag");
    await user.type(await main().findByLabelText("Text"), "slow");
    await user.click(main().getByRole("button", { name: "Ingest text" }));
    expect(
      await main().findByRole("button", { name: "Ingesting…" }),
    ).toBeDisabled();
    release();
    await waitFor(() =>
      expect(
        main().getByRole("button", { name: "Ingest text" }),
      ).toBeDisabled(),
    );
  });
});

describe("file ingestion (CA6, CA7, CA15, CA16)", () => {
  beforeEach(() => {
    flattenUploads();
  });

  const file = (name: string, content = "content", type = "text/plain") =>
    new File([content], name, { type });

  it("only accepts the allowed extensions in the picker", async () => {
    listDocuments([]);
    renderApp("/rag");
    const input = await main().findByLabelText("Files");
    expect(input).toHaveAttribute("accept", ".md,.txt,.pdf,.doc,.docx");
    expect(input).toHaveAttribute("multiple");
    expect(main().getByRole("button", { name: "Ingest file" })).toBeDisabled();
  });

  it("uploads each file and reports the result per file", async () => {
    let documents: unknown[] = [];
    const received: string[] = [];
    server.use(
      http.get(`${API}/rag/documents`, () => HttpResponse.json(documents)),
      http.post(`${API}/rag/files`, async ({ request }) => {
        const uploaded = (await request.json()) as { name: string };
        received.push(uploaded.name);
        if (uploaded.name === "bad.pdf") {
          return HttpResponse.json(
            {
              results: [
                {
                  name: "bad.pdf",
                  status: "rejected",
                  reason: "The file has no extractable text.",
                },
              ],
            },
            { status: 201 },
          );
        }
        const document = makeRagDocument({ name: uploaded.name, chunks: 2 });
        documents = [document, ...documents];
        return HttpResponse.json(
          { results: [{ name: uploaded.name, status: "ingested", document }] },
          { status: 201 },
        );
      }),
    );
    const { user } = renderApp("/rag");
    const input = await main().findByLabelText("Files");
    await user.upload(input, [
      file("notes.md"),
      file("bad.pdf", "x", "application/pdf"),
      file("plain.txt"),
    ]);
    await user.click(main().getByRole("button", { name: "Ingest 3 files" }));

    const results = within(
      await main().findByRole("list", { name: "File results" }),
    );
    await waitFor(() =>
      expect(
        main().getByText("Finished: 2 of 3 files ingested."),
      ).toBeVisible(),
    );
    expect(results.getByText(/notes\.md/).closest("li")).toHaveTextContent(
      "Ingested — 2 chunks",
    );
    expect(results.getByText(/bad\.pdf/).closest("li")).toHaveTextContent(
      "Rejected — The file has no extractable text.",
    );
    expect(results.getByText(/plain\.txt/).closest("li")).toHaveTextContent(
      "Ingested",
    );
    expect(received).toEqual(["notes.md", "bad.pdf", "plain.txt"]);
    // List refreshed without reloading the page.
    expect(main().getByText("notes.md", { selector: "p" })).toBeInTheDocument();
    expect(main().getByRole("button", { name: "Ingest file" })).toBeDisabled();
  });

  it("rejects an unsupported or oversized file locally and sends nothing for it", async () => {
    listDocuments([]);
    let uploads = 0;
    server.use(
      http.post(`${API}/rag/files`, () => {
        uploads += 1;
        return HttpResponse.json({ results: [] });
      }),
    );
    const { user } = renderApp("/rag");
    const input = await main().findByLabelText("Files");
    const big = file("big.txt");
    Object.defineProperty(big, "size", { value: 10 * 1024 * 1024 + 1 });
    // applyAccept off: simulate a drag-and-drop style selection of a bad type.
    const picker = userEventNoAccept();
    await picker.upload(input, [
      file("image.png", "png", "image/png"),
      big,
      file("empty.txt", ""),
    ]);
    await user.click(main().getByRole("button", { name: "Ingest 3 files" }));
    const results = within(
      await main().findByRole("list", { name: "File results" }),
    );
    await waitFor(() => {
      expect(results.getByText(/image\.png/).closest("li")).toHaveTextContent(
        "Unsupported file type",
      );
    });
    expect(results.getByText(/big\.txt/).closest("li")).toHaveTextContent(
      "larger than 10 MB",
    );
    expect(results.getByText(/empty\.txt/).closest("li")).toHaveTextContent(
      "The file is empty",
    );
    expect(uploads).toBe(0);
  });

  it("keeps going after a request fails and says why", async () => {
    listDocuments([]);
    server.use(
      http.post(`${API}/rag/files`, async ({ request }) => {
        const uploaded = (await request.json()) as { name: string };
        if (uploaded.name === "a.txt") {
          return HttpResponse.json(
            {
              statusCode: 503,
              message: "The vector database is not available.",
              dependency: "vector-database",
            },
            { status: 503 },
          );
        }
        const document = makeRagDocument({ name: uploaded.name });
        return HttpResponse.json(
          { results: [{ name: uploaded.name, status: "ingested", document }] },
          { status: 201 },
        );
      }),
    );
    const { user } = renderApp("/rag");
    await user.upload(await main().findByLabelText("Files"), [
      file("a.txt"),
      file("b.txt"),
    ]);
    await user.click(main().getByRole("button", { name: "Ingest 2 files" }));
    const results = within(
      await main().findByRole("list", { name: "File results" }),
    );
    await waitFor(() => {
      expect(results.getByText(/b\.txt/).closest("li")).toHaveTextContent(
        "Ingested",
      );
    });
    expect(results.getByText(/a\.txt/).closest("li")).toHaveTextContent(
      "Failed — The vector database is not available.",
    );
  });

  it("shows per-file progress and disables the button while uploading", async () => {
    listDocuments([]);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.post(`${API}/rag/files`, async ({ request }) => {
        const uploaded = (await request.json()) as { name: string };
        await gate;
        const document = makeRagDocument({ name: uploaded.name });
        return HttpResponse.json(
          { results: [{ name: uploaded.name, status: "ingested", document }] },
          { status: 201 },
        );
      }),
    );
    const { user } = renderApp("/rag");
    await user.upload(await main().findByLabelText("Files"), [
      file("a.txt"),
      file("b.txt"),
    ]);
    await user.click(main().getByRole("button", { name: "Ingest 2 files" }));
    const results = within(
      await main().findByRole("list", { name: "File results" }),
    );
    await waitFor(() => {
      expect(results.getByText(/a\.txt/).closest("li")).toHaveTextContent(
        "Uploading…",
      );
    });
    expect(results.getByText(/b\.txt/).closest("li")).toHaveTextContent(
      "Waiting",
    );
    expect(main().getByRole("button", { name: "Ingesting…" })).toBeDisabled();
    expect(main().getByLabelText("Files")).toBeDisabled();
    release();
    await waitFor(() =>
      expect(
        main().getByText("Finished: 2 of 2 files ingested."),
      ).toBeVisible(),
    );
  });

  it("keeps at most 10 files and tells the user", async () => {
    listDocuments([]);
    const { user } = renderApp("/rag");
    const many = Array.from({ length: 11 }, (_, i) => file(`f${i}.txt`));
    await user.upload(await main().findByLabelText("Files"), many);
    expect(main().getByText(/at most 10 files/)).toBeVisible();
    expect(
      main().getByRole("button", { name: "Ingest 10 files" }),
    ).toBeEnabled();
  });
});

describe("removing a document (CA12)", () => {
  it("asks for confirmation, then removes it and refreshes the list", async () => {
    const keep = makeRagDocument({ name: "Keep" });
    const drop = makeRagDocument({ name: "Drop" });
    let documents = [keep, drop];
    let deleted: string | undefined;
    server.use(
      http.get(`${API}/rag/documents`, () => HttpResponse.json(documents)),
      http.delete(`${API}/rag/documents/:id`, ({ params }) => {
        deleted = params.id as string;
        documents = documents.filter((d) => d.id !== params.id);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { user } = renderApp("/rag");
    await main().findByText("Drop");
    await user.click(main().getByRole("button", { name: "Remove Drop" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText(/Remove “Drop”\?/)).toBeInTheDocument();
    expect(deleted).toBeUndefined();
    await user.click(dialog.getByRole("button", { name: "Remove document" }));
    await waitFor(() =>
      expect(main().queryByText("Drop")).not.toBeInTheDocument(),
    );
    expect(deleted).toBe(drop.id);
    expect(main().getByText("Keep")).toBeInTheDocument();
  });

  it("does nothing when the confirmation is cancelled", async () => {
    let deletes = 0;
    listDocuments([makeRagDocument({ name: "Stay" })]);
    server.use(
      http.delete(`${API}/rag/documents/:id`, () => {
        deletes += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { user } = renderApp("/rag");
    await user.click(
      await main().findByRole("button", { name: "Remove Stay" }),
    );
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Cancel",
      }),
    );
    expect(main().getByText("Stay")).toBeInTheDocument();
    expect(deletes).toBe(0);
  });

  it("reports a failed removal and keeps the document", async () => {
    listDocuments([makeRagDocument({ name: "Sticky" })]);
    server.use(
      http.delete(`${API}/rag/documents/:id`, () =>
        HttpResponse.json(
          { statusCode: 503, message: "The vector database is not available." },
          { status: 503 },
        ),
      ),
    );
    const { user } = renderApp("/rag");
    await user.click(
      await main().findByRole("button", { name: "Remove Sticky" }),
    );
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Remove document",
      }),
    );
    expect(
      await screen.findByText(
        /Could not remove document\. The vector database is not available\./,
      ),
    ).toBeInTheDocument();
    expect(main().getByText("Sticky")).toBeInTheDocument();
  });
});
