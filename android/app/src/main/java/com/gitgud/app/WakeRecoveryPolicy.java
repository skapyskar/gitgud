package com.gitgud.app;

/** Bounded backoff for restarting the offline wake detector after recorder errors. */
final class WakeRecoveryPolicy {
    static final int MAX_RETRIES = 3;

    private WakeRecoveryPolicy() {}

    static boolean shouldRetry(int retryCount) {
        return retryCount < MAX_RETRIES;
    }

    static long delayMillis(int retryNumber) {
        if (retryNumber < 1 || retryNumber > MAX_RETRIES) throw new IllegalArgumentException("Invalid wake retry number");
        return 1000L << (retryNumber - 1);
    }
}
