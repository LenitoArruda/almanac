import { afterEach, describe, expect, it, vi } from "vitest";
import { uploadRagFile } from "./rag";

describe("uploadRagFile", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sends the file as multipart under the `files` field, without a JSON content type", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ results: [] }), { status: 201 }),
      );
    const file = new File(["hello"], "relatório.txt", { type: "text/plain" });
    await uploadRagFile(file);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://api.test/rag/files");
    expect(init.method).toBe("POST");
    // The browser must set multipart/form-data with its boundary itself.
    expect(init.headers).toBeUndefined();
    expect(init.body).toBeInstanceOf(FormData);
    const sent = (init.body as FormData).getAll("files");
    expect(sent).toHaveLength(1);
    expect((sent[0] as File).name).toBe("relatório.txt");
  });
});
