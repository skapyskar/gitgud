package com.gitgud.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import org.junit.Test;

public final class WakeRecoveryPolicyTest {
    @Test public void retriesThreeTimesWithIncreasingDelays() {
        assertTrue(WakeRecoveryPolicy.shouldRetry(0));
        assertTrue(WakeRecoveryPolicy.shouldRetry(2));
        assertFalse(WakeRecoveryPolicy.shouldRetry(3));
        assertEquals(1000L, WakeRecoveryPolicy.delayMillis(1));
        assertEquals(2000L, WakeRecoveryPolicy.delayMillis(2));
        assertEquals(4000L, WakeRecoveryPolicy.delayMillis(3));
    }

    @Test(expected = IllegalArgumentException.class)
    public void rejectsInvalidRetryNumber() {
        WakeRecoveryPolicy.delayMillis(0);
    }
}
