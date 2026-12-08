package com.gitgud.app;

import java.net.URI;
import java.util.Locale;

/** Allows cleartext API access only to loopback in debuggable builds. */
final class GitGudApiOriginPolicy {
    private GitGudApiOriginPolicy() {}

    static boolean isAllowed(URI origin, boolean debuggable) {
        if (origin == null || origin.getHost() == null || origin.getAuthority() == null ||
            origin.getUserInfo() != null || origin.getQuery() != null || origin.getFragment() != null) return false;

        if ("https".equalsIgnoreCase(origin.getScheme())) return true;
        if (!debuggable || !"http".equalsIgnoreCase(origin.getScheme())) return false;

        String host = origin.getHost().toLowerCase(Locale.ROOT);
        return "localhost".equals(host) || "127.0.0.1".equals(host);
    }
}
