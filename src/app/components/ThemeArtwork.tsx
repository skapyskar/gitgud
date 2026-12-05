"use client";

import { useTheme } from "./theme";

export type ThemeArtworkRole =
  | "today-skar"
  | "focus-skar"
  | "fam-skar"
  | "settings-scene";

const characterArtwork: Partial<Record<ThemeArtworkRole, { src: string; width: number; height: number }>> = {
  "today-skar": { src: "/theme-art/characters/today-skar-scout.webp", width: 1536, height: 1024 },
  "focus-skar": { src: "/theme-art/characters/focus-tock-skar.webp", width: 1568, height: 1003 },
  "fam-skar": { src: "/theme-art/characters/fam-group.webp", width: 1752, height: 897 },
};

/** Theme-specific illustration layer, kept separate from interactive UI and wallpaper. */
export default function ThemeArtwork({
  role,
  className = "",
  alt = "",
}: {
  role: ThemeArtworkRole;
  className?: string;
  alt?: string;
}) {
  const { skin } = useTheme();
  const character = characterArtwork[role];
  const src = character?.src ?? (skin === "turquoise-01"
    ? "/theme-art/turquoise-01/mascot-skar.png"
    : `/theme-art/${skin}/${role}.png`);
  return (
    // These transparent foreground characters sit over the selected theme's full wallpaper.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      className={`field-theme-art ${character ? "field-theme-characters" : ""} ${className}`}
      width={character?.width ?? 188}
      height={character?.height ?? 132}
      alt={alt}
      aria-hidden={alt ? undefined : true}
      decoding="async"
      loading="eager"
    />
  );
}
