package com.gitgud.app;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import java.net.URI;
import org.junit.Test;

public final class GitGudApiOriginPolicyTest {
    @Test public void allowsHttpsOriginsForDebugAndRelease() {
        assertTrue(GitGudApiOriginPolicy.isAllowed(URI.create("https://api.example.test"), false));
        assertTrue(GitGudApiOriginPolicy.isAllowed(URI.create("https://api.example.test"), true));
    }

    @Test public void allowsOnlyLoopbackHttpForDebugBuilds() {
        assertTrue(GitGudApiOriginPolicy.isAllowed(URI.create("http://127.0.0.1:3000"), true));
        assertTrue(GitGudApiOriginPolicy.isAllowed(URI.create("http://LOCALHOST:3000"), true));
        assertFalse(GitGudApiOriginPolicy.isAllowed(URI.create("http://127.0.0.1:3000"), false));
        assertFalse(GitGudApiOriginPolicy.isAllowed(URI.create("http://192.168.1.10:3000"), true));
        assertFalse(GitGudApiOriginPolicy.isAllowed(URI.create("http://example.test"), true));
    }

    @Test public void rejectsAmbiguousOrCredentialBearingOrigins() {
        assertFalse(GitGudApiOriginPolicy.isAllowed(URI.create("https://user:pass@example.test"), true));
        assertFalse(GitGudApiOriginPolicy.isAllowed(URI.create("https://example.test?redirect=elsewhere"), true));
        assertFalse(GitGudApiOriginPolicy.isAllowed(URI.create("file:///tmp/api"), true));
    }
}
