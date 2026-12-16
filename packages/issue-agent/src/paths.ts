/**
 * Path rules of the agent (spec 021 CA6). A path is accepted only when it is a clean relative path
 * inside the repository and not one of the forbidden files. Matching is case-insensitive so that
 * `Package.json` or `.GitHub/` cannot slip past on a case-insensitive file system.
 */
export type PathCheck =
  | { ok: true; path: string }
  | { ok: false; code: "invalid_path" | "forbidden_path"; detail: string };

const FORBIDDEN_DIRECTORIES = [
  ".github",
  ".git",
  ".agents",
  ".claude",
  ".opencode",
];

const LOCKFILES = new Set([
  "bun.lock",
  "bun.lockb",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "pnpm-lock.yaml",
]);

/** Files that hold dependencies, run on git hooks or instruct other agents. */
const FORBIDDEN_FILE_NAMES = new Set([
  "package.json",
  ".npmrc",
  "lefthook.yml",
  "lefthook.yaml",
  "agents.md",
  "claude.md",
]);

function isSecretFileName(name: string): boolean {
  return (
    name === ".env" ||
    name.startsWith(".env.") ||
    name.endsWith(".pem") ||
    name.endsWith(".key") ||
    name.endsWith(".p12") ||
    name.endsWith(".pfx") ||
    name.startsWith("id_rsa") ||
    name.startsWith("id_ed25519") ||
    isSecretDataFile(name)
  );
}

/** `secrets.json`, `credentials.yaml`...: data files only, so source code such as `secrets.ts` stays editable. */
const SECRET_DATA_EXTENSIONS = new Set([
  "",
  "json",
  "yaml",
  "yml",
  "toml",
  "ini",
  "txt",
  "env",
  "properties",
  "cfg",
  "conf",
]);

function isSecretDataFile(name: string): boolean {
  const dot = name.indexOf(".");
  const stem = dot < 0 ? name : name.slice(0, dot);
  if (stem !== "secrets" && stem !== "credentials") return false;
  const extension = dot < 0 ? "" : name.slice(name.lastIndexOf(".") + 1);
  return SECRET_DATA_EXTENSIONS.has(extension);
}

export function checkRepoPath(raw: string): PathCheck {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 300)
    return { ok: false, code: "invalid_path", detail: "empty or too long" };
  if (raw.includes("\0") || raw.includes("\\"))
    return {
      ok: false,
      code: "invalid_path",
      detail: "contains a NUL or a backslash",
    };
  if (raw.startsWith("/") || /^[A-Za-z]:/.test(raw))
    return { ok: false, code: "invalid_path", detail: "absolute path" };
  if ([...raw].some((char) => char.charCodeAt(0) < 0x20))
    return { ok: false, code: "invalid_path", detail: "control character" };
  const segments = raw.split("/");
  if (segments.some((s) => s === "" || s === "." || s === ".."))
    return {
      ok: false,
      code: "invalid_path",
      detail: "empty, dot or parent segment",
    };
  const lower = segments.map((s) => s.toLowerCase());
  const directories = lower.slice(0, -1);
  const name = lower[lower.length - 1] as string;
  if (
    lower.some((s) => FORBIDDEN_DIRECTORIES.includes(s)) ||
    directories.some((s) => s === "node_modules")
  )
    return { ok: false, code: "forbidden_path", detail: "protected directory" };
  if (
    FORBIDDEN_FILE_NAMES.has(name) ||
    LOCKFILES.has(name) ||
    isSecretFileName(name)
  )
    return { ok: false, code: "forbidden_path", detail: "protected file" };
  return { ok: true, path: raw };
}

export function isForbiddenOrInvalid(path: string): boolean {
  return !checkRepoPath(path).ok;
}

const BINARY_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "ico",
  "bmp",
  "pdf",
  "zip",
  "gz",
  "tgz",
  "woff",
  "woff2",
  "ttf",
  "otf",
  "eot",
  "mp3",
  "mp4",
  "mov",
  "wasm",
  "sqlite",
  "db",
]);

export function isBinaryPath(path: string): boolean {
  const dot = path.lastIndexOf(".");
  return dot >= 0 && BINARY_EXTENSIONS.has(path.slice(dot + 1).toLowerCase());
}
