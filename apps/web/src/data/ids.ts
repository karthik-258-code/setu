/** A random UUID v4 for event and session ids (WebCrypto; also available in Node for tests). */
export function newId(): string {
  return crypto.randomUUID();
}
