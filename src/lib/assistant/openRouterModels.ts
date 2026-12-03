export const OPENROUTER_MODELS = [
  { id: "google/gemma-4-26b-a4b-it:free", label: "Gemma 4 26B (free)" },
  { id: "openrouter/free", label: "OpenRouter Free Router" },
] as const;

export type OpenRouterModel = typeof OPENROUTER_MODELS[number]["id"];

export function isOpenRouterModel(input: unknown): input is OpenRouterModel {
  return OPENROUTER_MODELS.some(model => model.id === input);
}
