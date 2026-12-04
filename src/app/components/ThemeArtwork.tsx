"use client";

import { useTheme } from "./theme";

export type ThemeArtworkRole =
  | "today-skar"
  | "focus-skar"
  | "fam-skar"
  | "settings-scene";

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
  const src = skin === "turquoise-01"
    ? "/theme-art/turquoise-01/mascot-skar.png"
    : `/theme-art/${skin}/${role}.png`;
  return (
    // These are independently authored scene and character assets from each theme board.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      className={`field-theme-art ${className}`}
      width={188}
      height={132}
      alt={alt}
      aria-hidden={alt ? undefined : true}
      decoding="async"
      loading="eager"
    />
  );
}
