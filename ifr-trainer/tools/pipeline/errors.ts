/** Any malformed or unexpected source content. The build stops; nothing is guessed. */
export class DataParseError extends Error {
  override readonly name = "DataParseError";
}
