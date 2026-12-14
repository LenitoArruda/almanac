import { ApiError } from "@/lib/api/client";

// Mirrors the API limits (spec 013, open decision 3); the API enforces them too.
export const RAG_MAX_FILES = 10;
export const RAG_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const RAG_MAX_TEXT_CHARS = 100_000;
export const RAG_EXTENSIONS = [".md", ".txt", ".pdf", ".doc", ".docx"] as const;
export const RAG_ACCEPT = RAG_EXTENSIONS.join(",");

/** Reason a file cannot be sent, or null when it can. */
export function fileProblem(file: File): string | null {
  const dot = file.name.lastIndexOf(".");
  const extension = dot < 0 ? "" : file.name.slice(dot).toLowerCase();
  if (!(RAG_EXTENSIONS as readonly string[]).includes(extension)) {
    return "Unsupported file type. Use .md, .txt, .pdf, .doc or .docx.";
  }
  if (file.size === 0) return "The file is empty.";
  if (file.size > RAG_MAX_FILE_BYTES) return "The file is larger than 10 MB.";
  return null;
}

/**
 * Message for a failed /rag call. The API's own message is safe to show for
 * validation and dependency errors (it never carries internals or secrets).
 */
export function ragErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const known = [400, 413, 415, 503, 507].includes(error.status);
    if (known && error.serverMessage) return error.serverMessage;
    return error.message;
  }
  return "Something went wrong. Try again.";
}
