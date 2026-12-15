import { expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("@/test/fakeSupabase")).supabase }));
import { uploadedFiles } from "@/test/fakeSupabase";
import { photoUrl, storedFile, uploadScoreboard } from "./storage";

const OLD = "https://x.supabase.co/storage/v1/object/public/screenshots/me/1.jpg";

it("only understands our own files", () => {
  expect(storedFile(OLD)).toEqual({ bucket: "screenshots", path: "me/1.jpg" });
  expect(storedFile("scoreboards/me/1.jpg")).toEqual({ bucket: "scoreboards", path: "me/1.jpg" });
  expect(storedFile("https://evil.example/me/1.jpg")).toBeNull();
  expect(storedFile(null)).toBeNull();
});

it("keeps new photos private, and still opens old ones", async () => {
  const saved = await uploadScoreboard("me", new Blob(["x"], { type: "image/jpeg" }), "jpg");
  expect(saved).toMatch(/^scoreboards\/me\/\d+\.jpg$/);
  expect(uploadedFiles).toEqual([saved]);
  expect(await photoUrl(saved)).toMatch(/^signed:me\//);
  expect(await photoUrl(OLD)).toBe(OLD);
});
