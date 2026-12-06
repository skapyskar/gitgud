package com.gitgud.app;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Parses the offline recognizer's result without accepting commands that omit Skar. */
final class WakeCommand {
    private static final Pattern PREFIX = Pattern.compile(
        "^(?:skar|scar)\\b[\\p{Punct}\\s]*(.*)$", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private WakeCommand() {}

    /** Returns the spoken command (possibly empty), or null when the wake word is absent. */
    static String afterWakePhrase(String transcript) {
        if (transcript == null || transcript.length() > 2000) return null;
        Matcher match = PREFIX.matcher(transcript.trim().toLowerCase(Locale.ROOT));
        return match.matches() ? match.group(1).trim() : null;
    }
}
