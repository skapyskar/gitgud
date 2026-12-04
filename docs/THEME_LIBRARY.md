# GitGud theme library

GitGud ships the 21 palette variants from the supplied design libraries as selectable themes. Theme cards preview each palette's scene art. Scene art appears behind the web and mobile workspaces and in Today, Focus, and Fam feature panels. The selected theme's original GitGud mascot recolors appear in those panels and the assistant. Theme choice persists across reloads, and art is bundled for offline use.

| Theme ID | Display name | Palette |
| --- | --- | --- |
| `turquoise-01` | Turquoise | Dark |
| `orchid-01` | Orchid | Dark |
| `crimson-red-01` | Crimson Red | Dark |
| `jet-black-01` | Jet Black | Dark |
| `midnight-blue-01` | Midnight Blue | Dark |
| `wine-ash-01` | Wine Ash | Dark |
| `sunlit-yellow-01` | Sunlit Yellow | Dark |
| `orchid-02` | Orchid - varied scenes | Dark |
| `orchid-03` | Orchid - study room | Dark |
| `obsidian-black-01` | Obsidian Black | Dark |
| `emerald-forest-01` | Emerald Forest | Dark |
| `vibrant-sunset-01-light` | Vibrant Sunset - light | Light |
| `vibrant-sunset-02-dark` | Vibrant Sunset - dark I | Dark |
| `vibrant-sunset-03-dark` | Vibrant Sunset - dark II | Dark |
| `vibrant-sunset-04-dark` | Vibrant Sunset - dark III | Dark |
| `midnight-neon-01` | Midnight Neon | Dark |
| `earthy-minimal-01` | Earthy Minimal | Light |
| `pastel-aurora-01` | Pastel Aurora | Light |
| `aurora-dream-01` | Aurora Dream | Light |
| `electric-magenta-01` | Electric Magenta | Dark |
| `abyss-01` | Abyss | Dark |

The default is **Earthy Minimal**. Theme selection also selects the palette's light or dark mode so system controls match the preset. The legacy manual mode toggle, custom wallpaper uploader, and old user wallpapers have been removed. Each design-library theme has its own curated scene asset; the two entries without supplied scene PNGs use their editable abstract SVG. Existing `gg-prefs` entries are migrated to a valid library theme; old wallpaper data under `gg-bg` is cleared.

Each theme includes eight recolored originals from the GitGud character set: Skar, Skar Assistant, Scout, Tock, Pip, Moss, Link & Loop, and Skar Celebration. The design library's concept robots and unrelated character art are not used. The assets are local SVGs, so the same art loads in the website and offline Android bundle.

Palette tokens, scene asset paths, and ordered theme IDs live in `src/app/components/themes.json`. Theme application and first-paint restoration live in `src/app/components/theme.tsx`. Scene assets live under `public/theme-scenes/`; mascot variants live under `public/mascots/themes/<theme-id>/`.
