# GitGud assistant

The shared dashboard sends a bounded scene and conversation tail to the authenticated assistant API. OpenAI Chat Completions and Gemini GenerateContent return tool calls through their native function protocols. The server validates names and arguments and executes allowed operations through the same task services used by sync. Provider failures leave the existing results visible.

The assistant reads task and progression context, retrieves account Fam memberships and can create and complete tasks. Edits, deletions, undo and schedule application return proposals. The user sees the exact proposed changes in the dock. Approval uses a separate account-bound endpoint. The stored action expires after five minutes, checks entity versions and commits the approved operations and consumption together.

Schedule previews use the availability window selected in the dock, known task commitments, duration, deadline, tier and breaks. Applying a plan checks for overlaps again and rejects changed tasks. The planner currently covers a selected day and has no calendar integration or formal task dependency model.

Set `AI_PROVIDER` to `openai` or `gemini`. Set `AI_API_KEY` on the server and optionally specify `AI_MODEL`. Without provider configuration, the dock explains that the assistant is unavailable. The test suite uses controlled provider responses. [OpenAI function calling](https://developers.openai.com/api/docs/guides/function-calling), [Gemini function calling](https://aistudio.google.com/docs/function-calling)

Web speech uses browser support. Android recognition uses the system speech recognition service and requires microphone permission. Speech output uses speech synthesis where available. Text is available when recognition is unavailable.
