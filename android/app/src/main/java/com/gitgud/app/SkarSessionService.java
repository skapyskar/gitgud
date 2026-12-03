package com.gitgud.app;

import android.app.KeyguardManager;
import android.content.Intent;
import android.os.Bundle;
import android.service.voice.VoiceInteractionSession;
import android.service.voice.VoiceInteractionSessionService;

public final class SkarSessionService extends VoiceInteractionSessionService {
    @Override public VoiceInteractionSession onNewSession(Bundle args) {
        return new VoiceInteractionSession(this) {
            @Override public void onPrepareShow(Bundle input, int flags) {
                super.onPrepareShow(input, flags);
                setUiEnabled(false);
            }

            @Override public void onShow(Bundle input, int flags) {
                super.onShow(input, flags);
                if (getContext().getSystemService(KeyguardManager.class).isDeviceLocked()) {
                    GitGudWakeService.clearWake();
                    GitGudWakeService.resumeIfEnabled(getContext());
                    hide();
                    return;
                }
                Intent launch = new Intent(getContext(), MainActivity.class);
                String token = input == null ? null : input.getString(GitGudWakeService.WAKE_TOKEN);
                if (token != null) launch.putExtra(GitGudWakeService.WAKE_TOKEN, token);
                try {
                    startAssistantActivity(launch);
                } catch (RuntimeException error) {
                    GitGudWakeService.clearWake();
                    GitGudWakeService.resumeIfEnabled(getContext());
                } finally {
                    hide();
                }
            }
        };
    }
}
