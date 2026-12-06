import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !specifier.endsWith(".ts") && context.parentURL) {
      const candidate = fileURLToPath(new URL(`${specifier}.ts`, context.parentURL));
      if (existsSync(candidate)) return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});

const { isReminderRequest, parseLocalCommand } = await import("../src/lib/assistant/localCommands.ts");

test("a reminder request is not silently converted into a task", () => {
  assert.equal(parseLocalCommand("remind me to submit the assignment at 5 pm"), null);
  assert.equal(parseLocalCommand("I need to remember to call home tomorrow"), null);
  assert.equal(isReminderRequest("Skar, please remind me when class ends"), true);
  assert.equal(isReminderRequest("Set a reminder for tomorrow"), true);
  assert.equal(isReminderRequest("Explain how reminders work"), false);
});
