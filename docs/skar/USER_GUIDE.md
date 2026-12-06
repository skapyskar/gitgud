# Skar: current behavior guide

## Use the assistant

Open Assistant and type a request or use the microphone where the browser/device supports speech recognition. You can ask the deterministic local command set to list, add, complete, move, prioritize, rename, or delete supported tasks. More complex interpretation requires online AI, a configured provider, internet access, available quota, and an explicit online AI opt-in.

Change the current device's theme offline with an exact catalog name or ID, for example “use Orchid,” “switch theme to Midnight Blue,” or “set appearance to `emerald-forest-01`.”

You can also say “show the wallpaper,” “hide the wallpaper,” “animate the characters,” or “reduce animations for a low-end device.” These update only the current device's wallpaper visibility or character-animation preference. Uploading a wallpaper and other settings remain in Settings.

For online task search, try “show my overdue tasks sorted by deadline,” “find open S-tier academic tasks about networks,” “list my habits,” or “search the backlog for project notes.” Search can filter by list, completion state, tier and category, then sort by priority, deadline, schedule, title or newest. It returns at most 20 matches and reports when more remain so you can narrow the request.

When offline, the same chat can run a simpler local search: “find tasks about networks,” “search the backlog for project notes,” or “look for lab in my habits.” It searches cached open tasks by title, description, venue, or category and shows up to eight matches. Results may be stale until sync completes.

Offline search also supports explicit filters and sorting: “show completed tasks,” “show S-tier tasks,” “list academic tasks sorted by deadline,” or “sort my habits by title.” Say “show open tasks” to exclude completed entries. These queries use the current local cache, return at most eight results, and do not fetch more pages while offline.

Offline habit creation also supports recurrence: “create a daily habit called Read,” “make a habit called Gym every Monday, Wednesday and Friday,” or “new weekly habit named Walk on weekends.” Skar confirms the chosen weekdays after the existing local task API accepts it; recurrence exceptions and scheduled times still need the habit editor.

You can change an existing habit's repeat days offline with “change habit Gym to Mondays and Wednesdays,” “set my habit Reading for weekdays,” or “reschedule habit Yoga on weekends.” To skip just today's occurrence, say “skip today's habit Gym”; say “restore habit Gym” to put it back. Skipping does not complete the habit or award XP, and it does not change the weekly template. The name must resolve to one existing habit scheduled today. These actions are stored in the offline sync queue; if sync rejects a change, review it from the sync indicator.

Ask about a cached timetable day offline with “what classes do I have Monday?”, “what’s on my timetable Friday?” or “list tasks for next Wednesday.” Skar lists up to eight matching open entries and includes their saved times and venues when present. A bare weekday means its next occurrence (including today when it is today); “next [weekday]” means the following week's occurrence. The local cache may be stale until sync completes.

Offline, ask “show my habits” to list recurring habits or “what hasn't synced?” to review queued local changes and conflicts. The sync answer lists up to eight affected items and points to the sync indicator for retry/conflict controls; it does not resolve those changes by itself.

Ask “undo my latest timetable import” with online AI enabled. Review the entries and tap **Approve changes** to remove the batch. If any entry was edited, removed, or used to log progress, Skar stops the rollback so you can review those entries in Tasks. Imports created before rollback receipts were added need manual review.

## Configure online AI

Open Assistant settings → OpenRouter settings. Enter the OpenRouter model ID and key, save, then enable “Use online AI for other requests.” Saving a key does not itself consent to sending prompts to a model. The interface describes categories that can be sent. Free model routing, rate limits and model tool support can change and are not guaranteed.

After saving a key, **Test model capabilities** runs a short synthetic probe for plain chat, strict tool calling, tool-result follow-up, and streamed text. The probe sends no task data, chat history, preferences, or account context. It makes up to four small provider requests using the saved key and may consume free quota or paid credits. A passing probe records only this test result in the current settings view; it is not a guarantee that the provider or model will remain available.

In the same settings dialog, enable “Use my saved preferences with online AI” to let Skar use preferences you explicitly save. You can add/edit/delete up to 30 preferences or say “Remember that I prefer studying after 10 AM.” Memory is off by default. When enabled, relevant preferences may be sent with online requests; turning it off stops use but keeps entries until you delete them. Account deletion removes them.

## Saved routines

Open Assistant settings → Skar routines to manage saved routines. You can also ask Skar in chat, for example, “Make a morning routine that checks my tasks, then creates a daily task to plan my day.” Skar returns a step-by-step draft; review the steps and select **Save routine** to store it. To run one, ask for its exact saved name (for example, “Run my morning reset routine”), review the version and steps shown in chat, then select **Run routine**. Skar cannot execute from voice/model intent alone. If a conversational run fails or partially completes, chat offers **Review and resume run** with explicit confirmation; the manager also has **Review and resume** for the same routine version. Completed steps are skipped; a failed step is retried only when its transaction has no action receipt. Unknown outcomes and pending approvals remain blocked for reconciliation or review. Current routine steps can read selected app context/progress or create tasks. Multi-turn refinement, editing app settings, changing focus/audio, altering schedules, destructive actions, and undo are not supported yet. Deleting a routine retains its prior run records; the name can be reused.

On Android, open **Focus → Timer** and enable **Notify me when focus ends** for a local break notification. It is off by default and asks Android for notification permission when enabled. The cue follows the current timer when started, resumed, paused, or reset. Android may delay or suppress it due to notification, alarm, or battery settings. This is a device-local timer cue, not a configurable Skar automation rule; the web app does not promise background notifications.

## Saved chat sync

Chat history stays on this device unless you enable **Sync saved chats across devices** in Assistant settings. When enabled, the current and starred conversations are uploaded to your GitGud account and can be restored on another signed-in device. The server copy contains chat text and limited recovery metadata; it is not end-to-end encrypted. Turning sync off deletes server copies and keeps local history on this device. Sync does not restore live approval buttons, task-choice controls, active voice sessions, reminders, or in-flight workflows. Credential-like text is rejected by pattern checks, but those checks cannot recognize every secret; do not put API keys or passwords in chat.

## Fam invitations

With online AI enabled and Fam context selected, you can ask Skar to invite a member by username. Skar prepares a preview for a Fam you own or administer; it does not send the invitation from the model tool. Review the Fam and exact username, then select **Send invite**. The authenticated Fam endpoint checks your current role again. The recipient must accept the invitation. If the request loses its connection and the outcome is unknown, check the Fam invitations list before trying again.

For shared goals, Skar can prepare a proposal with a description and integer target. Select **Propose goal** to submit it for member voting; the proposal is not active unless the existing Fam voting threshold is reached. You can ask Skar to approve or oppose a specific open goal. It shows the exact goal and vote first, then requires a separate confirmation; an approval may activate the goal. Skar can also show incoming pending challenges and prepare an accept/decline choice, but submits it only after you confirm the exact challenge. Goal/challenge contributions and membership/role management remain in the Fam interface.

You can also ask Skar to challenge another Fam member. It will show the selected Fam member, metric, and target before sending the challenge after you confirm. The recipient still has to accept or decline it in the Fam interface.

## Timetables and approvals

Paste supported timetable text or a calendar `VCALENDAR`/ICS block and state the destination (Today, Habits, or Dump) and priority. You can also attach a JPEG, PNG, WebP or PDF with the paperclip in Assistant chat. Files are checked and read locally: text PDFs work on the website and Android; images and scanned PDF pages use bundled English OCR inside the Android app. Website image-only files show an explanation and are not uploaded. Skar previews changes; inspect each title, weekday, time, tier and venue before selecting Approve. Unknown slot codes should be clarified. Import-internal and existing schedule overlaps or duplicates are rejected both at preview and again at approval. ICS currently supports timed one-off events and simple indefinite weekly recurrences; all-day events, recurrence exceptions, complex/bounded recurrence rules, and ambiguous/nonexistent DST times are rejected. ICS is limited to 50 KB and 60 resulting periods. File limits are 15 MB, 8 PDF pages and 40,000 extracted characters. Raw files remain on-device; if you send the request with online AI enabled, extracted text is sent to your selected provider. Approval entries expire; schedule changes are rechecked before import.

## Reminders

On the Android app, give Skar a specific future time, for example “remind me to call home tomorrow at 8 PM” or “remind me to stretch in 15 minutes.” For a weekly reminder, say “remind me to take medicine every Monday at 8 PM”; for multiple days, say “remind me to review notes every Monday, Wednesday and Friday at 8 PM.” Android will ask for notification permission. Skar confirms only after Android accepts all local notifications in the schedule. Ask “show my reminders” to inspect active saved schedules; entries scheduled on this device can be cancelled there, including every weekday notification in a recurring reminder. The OS may delay or suppress delivery due to notification settings, battery controls, or system timing. “Cancel on this device” cancels only the device where you tap it; other devices may still have their own schedules. Vague times, browser-only scheduling and delivery confirmation are not supported yet.

## Android voice limits

Android hands-free wake requires the user to enable it, grant microphone/notification permissions, and select GitGud as the system digital assistant. Android/OEM power controls may suspend it. “Skar, add a task to study at 5” is designed to pass the words after the wake phrase directly into Skar; saying only “Skar” opens the assistant and asks what you need. The wake recognizer currently uses the bundled English Vosk model, so recognition accuracy depends on the model, pronunciation, noise and device speed. After a microphone error, the foreground listener retries three times with increasing delay; if recovery fails, open Assistant settings and choose **Retry background listening**. Universal always-on access, locked-device operation, or uninterrupted background capture is not guaranteed. In-app text and push-to-talk remain available. Browser wake listening requires a visible/foreground session and supported browser APIs.

In-app dictation ends about 2 seconds after meaningful speech. If the recognized text is only hesitation/noise such as “um” or repeated “aaa”, it waits up to 5 seconds for more speech and does not submit that filler as a command. Recognition engines vary, so review and correct the transcript before sending when needed.

Supported offline audio phrases include “play music,” “pause the music,” “skip song,” “play Hiding In The Blue,” “set music volume to 40 percent,” “volume up by 5 percent,” “seek to 30 seconds,” “forward 15 seconds,” “rewind 10 seconds,” “shuffle music,” “turn shuffle off,” “repeat track,” “repeat all,” “repeat off,” “what's playing,” “play rain sounds,” and “turn off the fireplace.” Music and ambience are independent channels and can play at the same time. Shuffle picks a random next item and does not save a shuffled queue across restarts.

## Current gaps

Skar can preview a deterministic plan across up to fourteen upcoming days using your configured daily availability and recurring weekly commitments. This is a bounded greedy planner, not a complete exam-planning optimizer; inspect the proposed slots and approve them before they are saved. Skar does not yet retain episodic conversation memory, refine routine drafts through multiple turns, or control all focus/music/settings/Fam operations. Check `CAPABILITY_MATRIX.md` before relying on an action.
