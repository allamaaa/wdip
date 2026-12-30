/** Reading data files in the browser. */

/** Returns the bytes of a file by its path relative to a data directory. */
export type ReadFile = (path: string) => Promise<ArrayBuffer>;

/** Reads from a web server, e.g. `fetchFrom("./navdata/v1/")`. */
export const fetchFrom = (base: string): ReadFile => async (path) => {
  const response = await fetch(base + path);
  if (!response.ok) throw new Error(`${base}${path}: HTTP ${response.status}`);
  return response.arrayBuffer();
};

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
