# GitGud Field Ledger

Field Ledger is the shared visual system for the GitGud website and Android app. It takes Hallmark’s Coral direction into a task workspace. The snake mark stays the identifier. The ruled quest ledger is the signature on the public site and in the live workspace.

## Surfaces and type

- The public site and web sign-in use warm paper. The workspace and Android entry follow the app’s light or dark preference.
- Paper is the canvas, a sheet holds working content, and a recessed surface holds controls. Ink gives text and primary actions contrast. Coral identifies the active selection, focus, and progress.
- Use the system sans for headings, labels, and controls. Reserve monospaced figures for numerical readouts.
- Source tokens live in `src/app/hallmark-tokens.css`. Use those roles for new surfaces and avoid one-off colors.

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
