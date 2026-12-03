package com.gitgud.app;

import android.content.Intent;
import android.os.Bundle;
import android.service.voice.VoiceInteractionService;

public final class SkarInteractionService extends VoiceInteractionService {
    private static SkarInteractionService ready;

    @Override public void onReady() {
        super.onReady();
        ready = this;
        GitGudWakeService.resumeIfEnabled(this);
    }

    @Override public void onShutdown() {
        if (ready == this) ready = null;
        stopService(new Intent(this, GitGudWakeService.class));
        super.onShutdown();
    }

    static boolean openSession(String token) {
        if (ready == null) return false;
        Bundle args = new Bundle();
        args.putString(GitGudWakeService.WAKE_TOKEN, token);
        try {
            // No screenshot or app contents are needed from the foreground app.
            ready.showSession(args, 0);
            return true;
        } catch (RuntimeException error) {
            return false;
        }
    }
}
