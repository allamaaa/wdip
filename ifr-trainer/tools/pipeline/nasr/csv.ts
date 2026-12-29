import { DataParseError } from "../errors.ts";

/** RFC 4180 parser. Strict: unterminated quotes and stray characters after a closing quote are errors. */
export function parseCsv(text: string, file: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let i = 0;
  const fail = (message: string): never => {
    throw new DataParseError(`${file}, row ${rows.length + 1}: ${message}`);
  };
  while (i < text.length) {
    let value: string;
    if (text[i] === '"') {
      let end = i + 1;
      for (;;) {
        end = text.indexOf('"', end);
        if (end === -1) return fail("unterminated quoted field");
        if (text[end + 1] !== '"') break;
        end += 2;
      }
      value = text.slice(i + 1, end).replaceAll('""', '"');
      i = end + 1;
    } else {
      const start = i;
      while (i < text.length && !",\r\n".includes(text[i]!)) i++;
      value = text.slice(start, i);
      if (value.includes('"')) fail("quote inside an unquoted field");
    }
    row.push(value);
    if (text[i] === ",") {
      i++;
      // A trailing comma means one more, empty, field.
      if (i === text.length || text[i] === "\r" || text[i] === "\n") row.push("");
      else continue;
    }
    if (text[i] === "\r") i++;
    if (text[i] === "\n") i++;
    else if (i < text.length) fail("unexpected character after a field");
    rows.push(row);
    row = [];
  }
  return rows;
}

export function formatCsv(rows: readonly (readonly string[])[]): string {
  return rows.map((r) => r.map((v) => `"${v.replaceAll('"', '""')}"`).join(",") + "\n").join("");
}
