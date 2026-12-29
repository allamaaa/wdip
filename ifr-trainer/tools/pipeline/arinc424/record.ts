import { DataParseError } from "../errors.ts";

export const RECORD_LENGTH = 132;

/** A decoded field together with exactly where it came from. */
export interface SourcedField<T> {
  readonly value: T;
  readonly raw: string;
  readonly locator: { readonly dataset: "cifp" | "nasr"; readonly file: string; readonly record: string; readonly field: string };
}

/** One 132-column ARINC 424 line. Columns are 1-based and inclusive, as in the specification. */
export class Arinc424Record {
  readonly line: string;
  readonly lineNumber: number;

  constructor(line: string, lineNumber: number) {
    if (line.length !== RECORD_LENGTH) {
      throw new DataParseError(`FAACIFP18 line ${lineNumber}: expected ${RECORD_LENGTH} columns, got ${line.length}`);
    }
    this.line = line;
    this.lineNumber = lineNumber;
  }

  get recordId(): string {
    return `line ${this.lineNumber}`;
  }

  /** Column text, exactly as it appears. */
  columns(first: number, last: number): string {
    return this.line.slice(first - 1, last);
  }

  /** Column text without padding; empty when blank. */
  text(first: number, last: number): string {
    return this.columns(first, last).trim();
  }

  /** Decodes a field, or returns null when the columns are blank. Malformed content throws. */
  optional<T>(name: string, first: number, last: number, decode: (raw: string) => T): SourcedField<T> | null {
    const raw = this.text(first, last);
    if (raw === "") return null;
    try {
      return {
        value: decode(raw),
        raw,
        locator: { dataset: "cifp", file: "FAACIFP18", record: this.recordId, field: `${name} (cols ${first}-${last})` },
      };
    } catch (e) {
      throw new DataParseError(`FAACIFP18 ${this.recordId}, ${name} (cols ${first}-${last}): ${(e as Error).message}`);
    }
  }

  required<T>(name: string, first: number, last: number, decode: (raw: string) => T): SourcedField<T> {
    const f = this.optional(name, first, last, decode);
    if (f === null) throw new DataParseError(`FAACIFP18 ${this.recordId}: ${name} (cols ${first}-${last}) is blank`);
    return f;
  }

  /** Section + subsection, e.g. "PI". For airport (P) records the subsection is in column 13. */
  get section(): string {
    const s = this.columns(5, 5);
    return s === "P" ? s + this.columns(13, 13) : this.columns(5, 6);
  }
}
