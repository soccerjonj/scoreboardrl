import { describe, expect, it } from "vitest";
import { photoTakenAt, takenAtFromBytes } from "./photoDate";

/** A photo file with an EXIF block in it, the way phones write one. */
function photo({ le = true, taken = "2026:12:14 21:30:05", offset = "", lead = "\xff\xd8\xff\xe1\0\0Exif\0\0" } = {}): Uint8Array {
  const tiff = new DataView(new ArrayBuffer(160));
  const put = (at: number, s: string) => [...s].forEach((c, i) => tiff.setUint8(at + i, c.charCodeAt(0)));
  const tag = (at: number, id: number, type: number, count: number, value: number) => {
    tiff.setUint16(at, id, le); tiff.setUint16(at + 2, type, le); tiff.setUint32(at + 4, count, le); tiff.setUint32(at + 8, value, le);
  };
  put(0, le ? "II" : "MM"); tiff.setUint16(2, 42, le); tiff.setUint32(4, 8, le);
  tiff.setUint16(8, 1, le); tag(10, 0x8769, 4, 1, 40);
  tiff.setUint16(40, offset ? 2 : 1, le); tag(42, 0x9003, 2, 20, 90); if (offset) tag(54, 0x9011, 2, 7, 120);
  put(90, taken); put(120, offset);
  return new Uint8Array([...[...lead].map((c) => c.charCodeAt(0)), ...new Uint8Array(tiff.buffer)]);
}
const local = new Date(2026, 11, 14, 21, 30, 5).getTime();

describe("takenAtFromBytes", () => {
  it("reads the time in either byte order, in the phone's own time", () => {
    expect(takenAtFromBytes(photo().buffer as ArrayBuffer)).toBe(local);
    expect(takenAtFromBytes(photo({ le: false }).buffer as ArrayBuffer)).toBe(local);
  });
  it("uses the time zone when there is one", () => {
    expect(takenAtFromBytes(photo({ offset: "-05:00" }).buffer as ArrayBuffer)).toBe(Date.parse("2026-12-15T02:30:05Z"));
  });
  it("finds it in HEIC and PNG files too", () => {
    expect(takenAtFromBytes(photo({ lead: "\0\0\0\x18ftypheic........\0\0\0\x06Exif\0\0" }).buffer as ArrayBuffer)).toBe(local);
    expect(takenAtFromBytes(photo({ lead: "\x89PNG....\0\0\0\xa0eXIf" }).buffer as ArrayBuffer)).toBe(local);
  });
  it("copes with files that have none, or a broken one", () => {
    expect(takenAtFromBytes(new Uint8Array(50).buffer)).toBeNull();
    expect(takenAtFromBytes(photo().slice(0, 60).buffer as ArrayBuffer)).toBeNull();
    expect(takenAtFromBytes(photo({ taken: "0000:00:00 00:00:00" }).buffer as ArrayBuffer)).toBeNull();
  });
});

describe("photoTakenAt", () => {
  const now = local + 3 * 3600_000;
  const file = (bytes: Uint8Array, lastModified: number) => {
    const f = new File([bytes as BlobPart], "a.jpg", { type: "image/jpeg", lastModified });
    if (!f.arrayBuffer) f.arrayBuffer = async () => bytes.buffer as ArrayBuffer;
    return f;
  };
  it("prefers the photo's own time, then an old file date", async () => {
    expect(await photoTakenAt(file(photo(), now), now)).toBe(local);
    expect(await photoTakenAt(file(new Uint8Array(50), now - 3600_000), now)).toBe(now - 3600_000);
  });
  it("doesn't trust a file date of right now, or a time in the future", async () => {
    expect(await photoTakenAt(file(new Uint8Array(50), now - 5000), now)).toBeNull();
    expect(await photoTakenAt(file(photo({ taken: "2031:01:01 00:00:00" }), now), now)).toBeNull();
  });
});
