# GitGud Field Ledger

Field Ledger is the shared visual system for the GitGud website and Android app. Its default palette is Juniper, with spruce in dark mode and a pale mineral green in light mode. The snake mark stays the identifier. The ruled quest ledger is the signature on the public site and in the live workspace.

## Surfaces and type

- The public site and web sign-in use the light palette, with a dark green ledger on the homepage. The workspace and Android entry follow the app’s light or dark preference.
- Use paper for the canvas, sheet for working content, and well for recessed controls. Keep routine borders quiet and use the stronger control border when readers need to see an input boundary.
- Use leaf green for actions, selections and completion. Amber marks earned XP and rewards. Mineral blue marks scheduling, pending sync and efficiency data. Plum marks tier S. Use the danger color for errors and destructive actions. Keep the labels and icons so meaning is clear without color.
- Use the system sans for headings, labels, and controls. Reserve monospaced figures for numerical readouts.
- Source tokens live in `src/app/hallmark-tokens.css`. Use those roles for new surfaces and avoid one-off colors.
- Juniper uses the saved `aurora` preference key so existing settings carry forward. Terminal changes the accent to mint. Zen provides mineral grey chrome for wallpaper choices.

## Characters

- Skar is the pale green snake with a stepped tail and amber bandana. Use the front pose where GitGud welcomes people, the resting pose when Today is clear, and the headphone pose in the assistant’s empty state. Use the firefly beside XP progress.
- Keep characters out of task rows and controls. Supply alt text when the picture introduces a character. Decorative poses use empty alt text alongside the real status or instructions.
- The four transparent WebP files in `public/mascots/` ship with both clients, including the offline Android bundle. The Android launch background in `capacitor.config.ts` and `styles.xml` matches the dark Juniper canvas.

## Composition

- Lead with the quest ledger or the work for the current screen. Keep counts, clocks, and explanations secondary.
- Desktop uses four snap pages and a shared top bar. Habits and Backlog use their own bounded lists.
- Android and narrow web retain the same six destinations. Analysis fits the XP and Activity sheets in one viewport.
- Keep wallpaper opt-in. Keep charts legible with or without it.

## Interaction

- Primary actions are ink-filled controls. Secondary actions use a rule or readable text. Use the same modest radius for each control family.
- Reserve motion for feedback. Give keyboard focus an immediate, contrasting outline and respect reduced motion.
- Preserve task, sync, account, and assistant states when changing presentation.

## Exports

The website imports the shared layers from `src/app/layout.tsx`. The Android bundle imports the same layers through `mobile/styles.css`.
