# GitGud assistant

GitGud runs recognized commands locally by default. Type or tap the microphone in Assistant. Say “help” for examples. Commands read the signed-in account’s local snapshot. Task changes use the same durable queue as the task editor and sync when connectivity returns.

Ask for today’s tasks, tomorrow’s tasks, overdue tasks, the backlog, the next task, or level progress. Add tasks and daily habits, move tasks between today and tomorrow, rename them, set priority, or log and undo one completion. Delete requires the on-screen confirmation, which expires after five minutes and applies only to the unchanged task. Task commands resolve exact titles. For duplicate titles, open the intended task, tap **Ask assistant**, and refer to “this task.” On the compact dashboard the assistant can also open a tab, change themes or wallpapers, and start a focus session.

## Voice input

Android uses the system on-device English recognizer when available on Android 12 or later. The first attempt requests microphone permission. A phone without the recognizer or the installed language pack still supports typed commands. Spoken replies use an installed offline English text-to-speech voice when available. Web uses the browser’s speech recognition and synthesis, which can depend on the browser’s network service. Background wake-by-name remains open. [Android SpeechRecognizer](https://developer.android.com/reference/android/speech/SpeechRecognizer)

## Optional online AI

Enable **Use online AI for other requests** in the dock to send unmatched requests to the authenticated assistant API. The shared dashboard sends a bounded scene and conversation tail. OpenAI Chat Completions and Gemini GenerateContent return tool calls through their native function protocols. The server validates names and arguments and executes allowed operations through the same task services used by sync. Provider failures leave the existing results visible.

The assistant reads the selected task, task and progression context, up to 30 days of productivity history, and account Fam memberships. It can create and complete tasks. Edits, deletions, undo and schedule application return proposals. The user sees the exact proposed changes in the dock. Approval uses a separate account-bound endpoint. The stored action expires after five minutes, checks entity versions and commits the approved operations and consumption together.

Schedule previews use the availability window selected in the dock, known task commitments, duration, deadline, tier and breaks. Applying a plan checks for overlaps again and rejects changed tasks. The planner currently covers a selected day and has no calendar integration or formal task dependency model.

For free OpenRouter inference, create an API key and set the server's `AI_PROVIDER=openrouter` and `AI_API_KEY` in the deployment environment. Redeploy to enable the assistant. This adapter always uses `openrouter/free`, ignores `AI_MODEL`, and reports free-tier limits. A single turn can consume multiple provider requests while calling tools. [OpenRouter API Keys](https://openrouter.ai/settings/keys), [Free Models Router](https://openrouter.ai/openrouter/free), [OpenRouter limits](https://openrouter.ai/docs/api_reference/limits)

The OpenAI and Gemini adapters accept an optional `AI_MODEL`. Without provider configuration, the dock explains that online AI is unavailable. The automated suite uses controlled provider responses. [OpenAI function calling](https://developers.openai.com/api/docs/guides/function-calling), [Gemini function calling](https://aistudio.google.com/docs/function-calling)
