import { expect, it } from "vitest";
import { jpegSize } from "../../tools/scenery/imagery.ts";

/** Start, a comment, the frame header with 512 lines of 1024 pixels, and the end. */
const jpeg = [0xff, 0xd8, 0xff, 0xfe, 0, 4, 1, 2, 0xff, 0xc0, 0, 11, 8, 2, 0, 4, 0, 1, 1, 0x11, 0, 0xff, 0xd9];

it("reads the size of a photograph, also with bytes after its end", () => {
  expect(jpegSize(Uint8Array.from(jpeg))).toEqual({ width: 1024, height: 512 });
  expect(jpegSize(Uint8Array.from([...jpeg, 0x87, 0x72, 0, 0]))).toEqual({ width: 1024, height: 512 });
});
it("refuses a cut-off file and an error page", () => {
  expect(() => jpegSize(Uint8Array.from(jpeg.slice(0, -2)))).toThrow(/without its end/);
  expect(() => jpegSize(new TextEncoder().encode("<html>Service unavailable</html>"))).toThrow(/not a JPEG/);
});
