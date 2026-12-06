package com.gitgud.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import org.junit.Test;

public final class WakeCommandTest {
    @Test public void acceptsWakeWordAloneForInteractivePrompt() {
        assertEquals("", WakeCommand.afterWakePhrase("Skar"));
        assertEquals("", WakeCommand.afterWakePhrase("  scar.  "));
    }

    @Test public void keepsCommandSpokenInSameBreath() {
        assertEquals("add a task to study at 5", WakeCommand.afterWakePhrase("Skar, add a task to study at 5"));
        assertEquals("pause the focus timer", WakeCommand.afterWakePhrase("scar: pause the focus timer"));
    }

    @Test public void rejectsNonPrefixMentionsAndOversizedTranscripts() {
        assertNull(WakeCommand.afterWakePhrase("please ask Skar to add a task"));
        assertNull(WakeCommand.afterWakePhrase("add a task"));
        assertNull(WakeCommand.afterWakePhrase("a".repeat(2001)));
        assertNull(WakeCommand.afterWakePhrase(null));
    }
}
