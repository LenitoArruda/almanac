/** Masks provider secrets in any text stored, logged or shown. */
export function maskSecrets(raw: string): string {
  return raw
    .replace(/sk-[A-Za-z0-9_*.-]+/g, 'sk-***')
    .replace(/Bearer\s+\S+/gi, 'Bearer ***');
}
