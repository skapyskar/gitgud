# GitGud theme artwork manifest

This directory contains the **page-role artwork** sourced from the design library, kept independent from the selected wallpaper and interactive controls. It is bundled locally for Android/offline use.

| Theme | Page roles included |
| --- | --- |
| Abyss | Today, Focus, Fam banner; original mascot family for empty Fam state; Settings |
| Aurora Dream | Today, Focus, Fam banner; original mascot family for empty Fam state; Settings |
| Crimson Red | Today, Focus, Fam banner; original mascot family for empty Fam state; Settings |
| Earthy Minimal | Today, Focus, Fam banner; original mascot family for empty Fam state; Settings |
| Electric Magenta | Today, Focus, Fam banner; original mascot family for empty Fam state; Settings |
| Emerald Forest | Today, Focus, Fam banner; original mascot family for empty Fam state; Settings |
| Jet Black | Today, Focus, Fam banner; original mascot family for empty Fam state; Settings |
| Midnight Blue | Today, Focus, Fam banner; original mascot family for empty Fam state; Settings |
| Midnight Neon | Today, Focus, Fam banner; original mascot family for empty Fam state; Settings |
| Obsidian Black | Today, Focus, Fam banner; original mascot family for empty Fam state; Settings |
| Orchid | Today, Focus, Fam banner; original mascot family for empty Fam state; Settings |
| Orchid – varied scenes | Today, Focus, Fam banner; original mascot family for empty Fam state; Settings |
| Orchid – study room | Today, Focus, Fam banner; original mascot family for empty Fam state; Settings |
| Pastel Aurora | Today, Focus, Fam banner; original mascot family for empty Fam state; Settings |
| Sunlit Yellow | Today, Focus, Fam banner; original mascot family for empty Fam state; Settings |
| Turquoise | Signature Skar illustration, reused as the available theme character source |
| Vibrant Sunset – light | Today, Focus, Fam banner; original mascot family for empty Fam state; Settings |
| Vibrant Sunset – dark I | Today, Focus, Fam banner; original mascot family for empty Fam state; Settings |
| Vibrant Sunset – dark II | Today, Focus, Fam banner; original mascot family for empty Fam state; Settings |
| Vibrant Sunset – dark III | Today, Focus, Fam banner; original mascot family for empty Fam state; Settings |
| Wine Ash | Today, Focus, Fam banner; original mascot family for empty Fam state; Settings |

## Asset details

- Source assets: `GitGud-Design-Library/themes/*/source/subparts/character-appearances/` from the five supplied design-library archives. The Turquoise library uses a different source layout and contributes `mascot-skar.png`.
- Theme-specific images live under `public/theme-art/<theme-id>/` and are selected by `src/app/components/ThemeArtwork.tsx`. Twenty variants have four clean page-role images (Today, Focus, Fam banner, Settings). Turquoise intentionally uses its single supplied mascot image for all page roles.
- The empty Fam state uses each theme's original recolored mascot-family SVG (`link-and-loop.svg`) from `public/mascots/themes/<theme-id>/`; this avoids the clipped, opaque character-board crops in the low-resolution Fam samples.
- The images are compact source artwork (roughly 38–197 px wide); they remain decorative scene companions, not full-resolution UI or editable vectors. The larger traced files in the archive include traced composite/reference art and are not substituted for native controls.
- Existing named mascot SVGs under `public/mascots/` remain separate from these raster compositions and are retained for pose-specific use and future animation. Decorative theme art uses empty alt text unless it communicates meaningful scene context.
- Assistant poses and live XP/streak indicators use the named, recolored mascot SVGs under `public/mascots/`, rather than source crops that embed sample UI or placeholder numbers. The unused `assistant-skar.png` and `xp-mascot-or-icon.png` crops were excluded from the runtime bundle for this reason.
- All theme art ships with the app, so theme selection requires no network request. Role images lazy-load when their screen is first rendered.

## Known source limitation

Turquoise's supplied library contains a single mascot illustration rather than the per-screen role set shipped by the other twenty variants. The component uses that signature character in the available page-role slots. No artwork is synthesized or represented as a distinct source illustration for Turquoise.

Some supplied character-appearance crops are very small and include portions of their concept-board labels. Those assets remain out of the product UI. Scene art is used where its crop is clean; current, data-driven values and accessible live controls remain native UI.
