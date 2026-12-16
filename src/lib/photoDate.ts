/**
 * When a photo was taken, read from the EXIF data inside the file. Phones write
 * the same block into JPEG and HEIC photos, and screenshots carry it in PNG, so
 * this looks for the block itself instead of parsing each format.
 */
const TAKEN = 0x9003, TAKEN_OFFSET = 0x9011, CHANGED = 0x0132, EXIF_IFD = 0x8769;

function readBlock(view: DataView, start: number): number | null {
  const order = view.getUint16(start);
  if (order !== 0x4949 && order !== 0x4d4d) return null;
  const le = order === 0x4949;
  if (view.getUint16(start + 2, le) !== 42) return null;

  const tags = (at: number) => {
    const found = new Map<number, { count: number; value: number; at: number }>();
    const n = view.getUint16(at, le);
    for (let i = 0; i < n; i++) {
      const e = at + 2 + i * 12;
      found.set(view.getUint16(e, le), { count: view.getUint32(e + 4, le), value: view.getUint32(e + 8, le), at: e + 8 });
    }
    return found;
  };
  const text = (t?: { count: number; value: number; at: number }) => {
    if (!t) return "";
    const from = t.count > 4 ? start + t.value : t.at;
    return Array.from({ length: Math.min(t.count, 32) }, (_, i) => String.fromCharCode(view.getUint8(from + i))).join("").replace(/\0.*$/, "");
  };

  const main = tags(start + view.getUint32(start + 4, le));
  const exif = main.has(EXIF_IFD) ? tags(start + main.get(EXIF_IFD)!.value) : new Map();
  const m = (text(exif.get(TAKEN)) || text(main.get(CHANGED))).match(/^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/);
  if (!m) return null;
  const offset = text(exif.get(TAKEN_OFFSET)).match(/^[+-]\d\d:\d\d$/)?.[0] ?? ""; // none means the phone's own time
  const at = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${offset}`);
  return Number.isNaN(at) ? null : at;
}

export function takenAtFromBytes(buffer: ArrayBuffer): number | null {
  const b = new Uint8Array(buffer);
  const view = new DataView(buffer);
  for (let i = 0; i + 12 < b.length; i++) {
    const jpeg = b[i] === 0x45 && b[i + 1] === 0x78 && b[i + 2] === 0x69 && b[i + 3] === 0x66 && b[i + 4] === 0 && b[i + 5] === 0; // "Exif\0\0"
    const png = b[i] === 0x65 && b[i + 1] === 0x58 && b[i + 2] === 0x49 && b[i + 3] === 0x66; // "eXIf"
    if (!jpeg && !png) continue;
    try {
      const at = readBlock(view, i + (jpeg ? 6 : 4));
      if (at) return at;
    } catch { /* not a whole block after all; keep looking */ }
  }
  return null;
}

/** Null when there's no telling. */
export async function photoTakenAt(file: File, now = Date.now()): Promise<number | null> {
  const sane = (t: number | null) => (t && t <= now + 60_000 && t > Date.UTC(2015, 6, 7) ? Math.min(t, now) : null); // the day the game came out
  try {
    const at = sane(takenAtFromBytes(await file.arrayBuffer()));
    if (at) return at;
  } catch { /* fall through */ }
  // Phones stamp a copy made for the browser with the current time, which says nothing.
  return file.lastModified < now - 2 * 60_000 ? sane(file.lastModified) : null;
}
