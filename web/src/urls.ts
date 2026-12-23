/**
 * Decodes part of a URL like the server does: a stray `%` stays as it is, and
 * bytes that are not UTF-8 become replacement characters.
 */
export function percentDecode(text: string): string {
  return text.replace(/(?:%[0-9a-f]{2})+/gi, (escapes) => {
    const bytes = escapes.slice(1).split('%').map((hex) => parseInt(hex, 16));
    return new TextDecoder('utf-8', { ignoreBOM: true }).decode(Uint8Array.from(bytes));
  });
}
