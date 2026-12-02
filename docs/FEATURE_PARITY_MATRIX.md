# Feature parity during recovery

| Feature | Web | Android online | Android offline and synchronization | Status |
| --- | --- | --- | --- | --- |
| Username and password | Existing session flow | Shared backend and native cookie bridge | Previously synced account can open the local shell | Implemented but partially verified |
| GitHub and Google OAuth, signup and profile setup | Existing web flows | Web onboarding required | Connectivity required | Android parity incomplete |
| Daily tasks, Dump and frequency | Shared dashboard and mutation queue | Same dashboard and routes | Create, edit, progress and delete use the account queue | Implemented and verified for the release scenario in Chromium and Android emulator |
| Weekly habits and generated instances | Existing dashboard and locked domain service | Shared dashboard | Instance creation and follow-up ticks are projected and synchronized. Cross-day synchronization needs verification | Implemented but partially verified |
| Scheduling and deadlines | Shared dashboard | Shared forms and task routes | Task field edits queue locally | Implemented but partially verified |
| XP, coins, levels, streaks and DayLog | PostgreSQL authoritative | Pull refreshes authoritative values | Cached totals until acknowledgement and pull | Implemented but partially verified |
| Focus, themes and audio | Existing screens, assets and tests | Shared screens and bundled assets | Focus and audio assets are local | Android execution unverified |
| Fam membership, invitations, roles, goals, challenges, achievements and rankings | Existing routes and screens | Shared Fam screen using online routes | Read and write interaction requires connectivity | Android execution unverified |
| Overview Fam summary and GitHub linkage | Server dashboard props | Android currently lacks the equivalent summary and linkage props | Unavailable | Partially implemented |
| Assistant and approval | Shared dock, provider tools and server approval | Same dock and API | Chat requires connectivity | Implemented but partially verified |
| Voice | Browser speech where supported | Native recognition plus WebView speech output | Recognition depends on device service | Implemented but partially verified. Emulator permission paths passed. Live transcription remains open |
