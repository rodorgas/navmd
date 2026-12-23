/** Reads what an earlier page stored, if anything usable. */
export function stored<T>(storage: () => Storage, key: string, fallback: T): T {
  try {
    return JSON.parse(storage().getItem(key)!) ?? fallback;
  } catch {
    return fallback;
  }
}
