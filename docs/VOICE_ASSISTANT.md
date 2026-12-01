# Context-Aware Voice Assistant — GitGud

## Architecture
- **Frontend:** `src/app/dashboard/components/VoiceAssistantDock.tsx` + `src/lib/voice/speech.ts` (Web Speech API `SpeechRecognition` & `speechSynthesis` with text fallback).
- **Backend:** `POST /api/assistant/chat` -> `src/lib/assistant/provider.ts` -> `src/lib/assistant/tools.ts`.
- **Permissions:** `next.config.ts` sets `Permissions-Policy: camera=(), microphone=(self), geolocation=()`.

## Supported Tools
`get_scene`, `create_task`, `update_task`, `delete_task`, `complete_task`, `uncomplete_task`, `plan_schedule`, `get_fam_info`, `undo_last_action`.

## Configuration
- `AI_PROVIDER`: `openai` | `gemini` | `mock` (defaults to `mock` when no key is set).
- `AI_MODEL`: e.g., `gpt-4o-mini`.
- `AI_API_KEY`: Server-side API key (never exposed to client bundles).
