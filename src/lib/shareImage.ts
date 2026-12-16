/** Turning part of the screen into a picture, and handing it to the phone's share sheet. */
import * as htmlToImage from "html-to-image";

/** As data, so a picture that can't be read across sites never spoils the image. */
export async function inlined(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function drawImage(el: HTMLElement, pixelRatio: number): Promise<Blob | null> {
  await document.fonts?.ready;
  const options = { width: el.offsetWidth, height: el.offsetHeight, pixelRatio, backgroundColor: getComputedStyle(el).backgroundColor };
  await htmlToImage.toBlob(el, options); // Safari leaves fonts and pictures out of the first one
  return htmlToImage.toBlob(el, options);
}

/** Opens the share sheet where there is one, otherwise downloads the file. */
export async function shareImage(image: Blob, filename: string): Promise<"shared" | "saved" | "cancelled" | "failed"> {
  const file = new File([image], filename, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return "shared";
    } catch (err) {
      return (err as Error).name === "AbortError" ? "cancelled" : "failed";
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(image);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return "saved";
}
