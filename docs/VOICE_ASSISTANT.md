# GitGud assistant

The shared dashboard sends a bounded scene and conversation tail to the authenticated assistant API. OpenAI Chat Completions and Gemini GenerateContent return tool calls through their native function protocols. The server validates names and arguments and executes allowed operations through the same task services used by sync. Provider failures leave the existing results visible.

The assistant reads the selected task, task and progression context, up to 30 days of productivity history, and account Fam memberships. It can create and complete tasks. Edits, deletions, undo and schedule application return proposals. The user sees the exact proposed changes in the dock. Approval uses a separate account-bound endpoint. The stored action expires after five minutes, checks entity versions and commits the approved operations and consumption together.

Schedule previews use the availability window selected in the dock, known task commitments, duration, deadline, tier and breaks. Applying a plan checks for overlaps again and rejects changed tasks. The planner currently covers a selected day and has no calendar integration or formal task dependency model.

For free OpenRouter inference, create an API key and set the server's `AI_PROVIDER=openrouter` and `AI_API_KEY` in the deployment environment. Redeploy to enable the assistant. This adapter always uses `openrouter/free`, ignores `AI_MODEL`, and reports free-tier limits. A single turn can consume multiple provider requests while calling tools. [OpenRouter API Keys](https://openrouter.ai/settings/keys), [Free Models Router](https://openrouter.ai/openrouter/free), [OpenRouter limits](https://openrouter.ai/docs/api_reference/limits)

The OpenAI and Gemini adapters accept an optional `AI_MODEL`. Without provider configuration, the dock explains that the assistant is unavailable. The automated suite uses controlled provider responses. [OpenAI function calling](https://developers.openai.com/api/docs/guides/function-calling), [Gemini function calling](https://aistudio.google.com/docs/function-calling)

Web speech uses browser recognition and synthesis. Android uses the system speech recognition service and text-to-speech engine. Use the microphone button in Assistant to start listening. Android requests microphone permission on first use. Text remains available if the device has no recognition service. Wake-by-name remains open.
