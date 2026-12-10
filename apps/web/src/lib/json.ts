export type JsonParseResult =
  { ok: true; value: unknown } | { ok: false; message: string };

export function parseJsonInput(text: string): JsonParseResult {
  if (!text.trim()) {
    return { ok: false, message: "Enter a JSON payload." };
  }
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, message: "Payload is not valid JSON." };
  }
}
