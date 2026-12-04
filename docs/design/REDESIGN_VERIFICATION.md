# GitGud visual redesign verification

Visual evidence in [`visual-review/`](visual-review/) was captured from the real Next.js app using Chromium on the local development server. `website-1280.png` is the public desktop landing page; the other images use the app's local-only synthetic QA fixture with populated and empty data, including a 360 XP day. No production account data was used.

## Screens and states reviewed

| Screen/state | Evidence |
| --- | --- |
| Today, populated task queue | [today-390.png](visual-review/today-390.png) |
| Tasks, quests/habits/backlog | [tasks-390.png](visual-review/tasks-390.png) |
| Focus, timer and scene | [focus-390.png](visual-review/focus-390.png) |
| Analysis and XP chart | [analysis-390.png](visual-review/analysis-390.png) |
| Fam empty state with theme mascot family | [fam-390.png](visual-review/fam-390.png) |
| Assistant welcome and quick prompts | [assistant-390.png](visual-review/assistant-390.png) |
| Expanded performance history | [history-390.png](visual-review/history-390.png) |
| Theme settings and wallpaper enabled | [pastel-settings-390.png](visual-review/pastel-settings-390.png) |
| Same theme with wallpaper disabled | [pastel-no-wallpaper-390.png](visual-review/pastel-no-wallpaper-390.png) |
| Public desktop website | [website-1280.png](visual-review/website-1280.png) |

## Automated visual checks

The browser capture script exercised six app tabs at 320, 360, 390 and 430 CSS-pixel viewport widths, checked horizontal overflow, loaded every theme option, switched wallpaper off and checked the focus timer/history and assistant UI. Result: no browser exceptions, no reported horizontal overflow, all 21 theme options rendered and their thumbnail artwork loaded. This is a component-level browser preview with synthetic data, not a device/emulator acceptance run.

## GitHub Actions

For commit `90fba17`, the Android CI job passed, as did the web job's lint, TypeScript, Prisma validation/migration, task-transaction integration tests, unit tests and production build. The final authenticated browser synchronization step failed at the existing desktop navigation assertion in `tests/browser-sync.integration.mjs:393` (expected `Overview`, `Habits`, `Backlog`, `Fam`; received an empty list). The identical assertion also failed on the immediately preceding `main` commit before this redesign, so it is recorded as a pre-existing CI issue, not a passed check. [Run details](https://github.com/skapyskar/gitgud/actions/runs/47438889354).

## Platform limitations

The web bundle was copied into the Capacitor Android project and `assembleDebug` completed with JDK 21 and Android SDK 36. `apksigner verify --verbose` passed for the generated debug APK (about 118 MB). `adb devices -l` reports no attached device, so installation, native system-bar rendering and on-device interaction were not verified in this session. Source artwork in the design libraries is low resolution (roughly 38–197 px wide) and some source crops contain concept-board UI/text. The shipped page art excludes known contaminated crops; native controls and values remain live UI. Larger user-selected wallpapers are separate and optional.
