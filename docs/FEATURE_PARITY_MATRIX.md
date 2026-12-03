# Feature parity during recovery

| Feature | Web | Android online | Android offline and synchronization | Status |
| --- | --- | --- | --- | --- |
| Username and password | Existing session flow | Shared backend and native cookie bridge | Previously synced account can open the local shell | Implemented but partially verified |
| GitHub and Google OAuth, signup and profile setup | Existing web flows | Google uses the shared web OAuth flow and verified app handoff. New-account setup uses the website | Connectivity required | Android Google exchange verified locally. Live Google account sign-in remains open |
| Daily tasks, Dump and frequency | Shared dashboard and mutation queue | Same dashboard and routes | Create, edit, progress and delete use the account queue | Implemented and verified for the release scenario in Chromium and Android emulator |
| Weekly habits and generated instances | Existing dashboard and locked domain service | Shared dashboard | Instance creation and follow-up ticks are projected and synchronized. Cross-day synchronization needs verification | Implemented but partially verified |
| Scheduling and deadlines | Existing desktop planner and compact mobile forms | Compact editor has scheduled day, repeat days, deadline, duration and repetition count. Assistant can propose timed plans | Task field edits queue locally | Implemented but partially verified |
| XP, coins, levels, streaks and DayLog | PostgreSQL authoritative | Pull refreshes authoritative values | Cached totals until acknowledgement and pull | Implemented but partially verified |
| Focus, themes and audio | Existing web audio player including track import and ambience mixing | Compact timer, theme settings and native Media3 player with system media controls | Bundled tracks and one ambience at a time play locally | Android import and ambience mixing remain open |
| Fam membership, invitations, roles, goals, challenges, achievements and rankings | Existing routes and screens | Shared Fam screen using online routes | Read and write interaction requires connectivity | Android execution unverified |
| Overview Fam summary and GitHub linkage | Server dashboard props | Android currently lacks the equivalent summary and linkage props | Unavailable | Partially implemented |
| Assistant and approval | Shared dock, provider tools, personal OpenRouter model IDs and server approval | Same dock and API | Some navigation, focus and appearance commands run locally. Provider chat requires connectivity | Tool and approval tests passed against PostgreSQL with controlled provider responses. Live OpenRouter and broader Fam/account commands remain open |
| Voice | Browser speech where supported | Native push-to-talk, spoken follow-ups and opt-in “Hey GitGud” detection | Wake detection uses a downloaded offline model. Transcription and replies depend on installed device speech services | Physical-phone transcription, spoken replies and wake phrase accuracy remain unverified |
