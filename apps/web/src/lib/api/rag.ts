import { apiRequest } from "./client";
import type { RagDocument, RagFileResult } from "./types";

export const listRagDocuments = () =>
  apiRequest<RagDocument[]>("GET", "/rag/documents");

export const createRagText = (payload: { title?: string; text: string }) =>
  apiRequest<RagDocument>("POST", "/rag/texts", payload);

/** One file per request, so the page can show progress and failures per file. */
export function uploadRagFile(file: File) {
  const form = new FormData();
  form.append("files", file);
  return apiRequest<{ results: RagFileResult[] }>("POST", "/rag/files", form);
}

export const deleteRagDocument = (id: string) =>
  apiRequest<void>("DELETE", `/rag/documents/${encodeURIComponent(id)}`);
