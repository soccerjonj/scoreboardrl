/** Sending a photo to the scoreboard reader. */
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

export type ParsedPlayer = {
  name: string;
  team: "blue" | "orange";
  score: number;
  goals: number;
  assists: number;
  saves: number;
  shots: number;
  damage?: number | null;
  is_mvp: boolean;
  mmr?: number | null;
  mmr_change?: number | null;
  rank_tier?: string | null;
  rank_division?: string | null;
};

export type ParsedScoreboard = {
  game_mode: Database["public"]["Enums"]["game_mode"];
  game_type: "competitive" | "casual";
  result?: "win" | "loss";
  division_change?: "up" | "down" | "none";
  new_rank_tier?: string;
  new_rank_division?: string;
  players: ParsedPlayer[];
};

/** `limit`: no more photos today. `busy`: too many at once, so wait and ask again. */
export class ReadError extends Error {
  constructor(public kind: "limit" | "busy" | "failed", message: string) { super(message); }
}

const readRaw = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target?.result as string);
    reader.onerror = () => reject(new Error("Couldn't open that photo."));
    reader.readAsDataURL(file);
  });

const shrink = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      // The stat digits are tiny, especially on an angled photo of a TV: 1920px
      // at 0.82 blurred them enough that camera photos routinely failed.
      const scale = Math.min(1, 2560 / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.92));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Couldn't open that photo.")); };
    img.src = url;
  });

export const isHeic = (file: File) => /^image\/hei[cf]$/.test(file.type) || /\.hei[cf]$/i.test(file.name);
export const isPhoto = (file: File) => file.type.startsWith("image/") || isHeic(file);

export type ReadyPhoto = { dataUrl: string; mimeType: string };

/**
 * Photos go as they are unless they're too big to send (about 5 MB), since
 * shrinking costs accuracy. Chrome can't open HEIC to shrink it, but the reader can.
 */
export async function preparePhoto(file: File): Promise<ReadyPhoto> {
  if (isHeic(file)) return { dataUrl: await readRaw(file), mimeType: "image/heic" };
  if (file.size > 5 * 1024 * 1024) return { dataUrl: await shrink(file), mimeType: "image/jpeg" };
  return { dataUrl: await readRaw(file), mimeType: file.type || "image/jpeg" };
}

export async function readScoreboard({ dataUrl, mimeType }: ReadyPhoto, rlName?: string | null): Promise<ParsedScoreboard> {
  const { data, error } = await supabase.functions.invoke("parse-scoreboard", {
    body: { image_base64: dataUrl.split(",")[1] ?? dataUrl, user_rl_name: rlName, mime_type: mimeType },
  });
  if (error) throw new ReadError("failed", error.message);
  if (data?.error === "daily_limit" || data?.error === "quota_exceeded") {
    throw new ReadError("limit", data.message || "You've hit the photo limit for now. You can still enter games manually.");
  }
  if (data?.error === "rate_limited") throw new ReadError("busy", data.message || "You're going too fast. Wait a few seconds and try again.");
  if (!data || data.error) throw new ReadError("failed", data?.error ?? "The photo reader didn't answer.");
  return data as ParsedScoreboard;
}
