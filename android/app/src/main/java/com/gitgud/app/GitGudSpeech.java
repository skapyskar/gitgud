package com.gitgud.app;

import android.Manifest;
import android.media.AudioManager;
import android.content.Intent;
import android.app.NotificationManager;
import android.app.role.RoleManager;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.annotation.ActivityCallback;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import androidx.core.content.ContextCompat;
import java.util.ArrayList;
import java.util.Locale;

@CapacitorPlugin(name = "GitGudSpeech", permissions = {
    @Permission(alias = "mic", strings = {Manifest.permission.RECORD_AUDIO}),
    @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS})
})
public class GitGudSpeech extends Plugin {
    private SpeechRecognizer recognizer;
    private PluginCall pending;
    private TextToSpeech voice;
    private boolean voiceReady;
    private String queuedSpeech;
    private PluginCall speechReply;
    private int utteranceSequence;
    private AudioManager audioManager;
    private final AudioManager.OnAudioFocusChangeListener speechFocusListener = change -> {
        if (change < AudioManager.AUDIOFOCUS_GAIN && voice != null) {
            voice.stop();
            finishSpeech(false);
        }
    };

    @PluginMethod
    public void startWake(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            call.reject("Hands-free Skar requires Android 12 or newer.");
            return;
        }
        var role = getContext().getSystemService(RoleManager.class);
        if (role == null || !role.isRoleAvailable(RoleManager.ROLE_ASSISTANT)) {
            call.reject("This device does not offer a default assistant role.");
            return;
        }
        if (!GitGudWakeService.isSelected(getContext())) {
            startActivityForResult(call, role.createRequestRoleIntent(RoleManager.ROLE_ASSISTANT), "afterAssistantRole");
            return;
        }
        requestWakePermissions(call);
    }

    @ActivityCallback
    private void afterAssistantRole(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (!GitGudWakeService.isSelected(getContext())) {
            call.reject("Choose GitGud as your default digital assistant to use hands-free Skar.");
            return;
        }
        requestWakePermissions(call);
    }

    private void requestWakePermissions(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAliases(new String[]{"mic", "notifications"}, call, "afterWakePermissions");
        } else if (getPermissionState("mic") != PermissionState.GRANTED) {
            requestPermissionForAlias("mic", call, "afterWakePermissions");
        } else afterWakePermissions(call);
    }

    @PermissionCallback
    private void afterWakePermissions(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            var notifications = getContext().getSystemService(NotificationManager.class);
            if (getPermissionState("mic") != PermissionState.GRANTED || !notifications.areNotificationsEnabled()) {
                call.reject("Enable microphone and notifications to use background listening.");
                return;
            }
            try {
                finish(null, "Starting background listening");
                GitGudWakeService.setEnabled(getContext(), true);
                ContextCompat.startForegroundService(getContext(), new Intent(getContext(), GitGudWakeService.class));
                call.resolve();
            } catch (RuntimeException error) { call.reject("Open GitGud to start background listening."); }
        });
    }

    @PluginMethod
    public void stopWake(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            GitGudWakeService.disable(getContext());
            call.resolve();
        });
    }

    @PluginMethod
    public void resumeWake(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (pending == null && speechReply == null) GitGudWakeService.resumeIfEnabled(getContext());
            call.resolve();
        });
    }

    @PluginMethod
    public void wakeState(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            var result = new JSObject();
            result.put("status", GitGudWakeService.status);
            result.put("enabled", GitGudWakeService.isEnabled(getContext()) && GitGudWakeService.isSelected(getContext()));
            String wakeCommand = GitGudWakeService.consumeWakeCommand(getActivity().getIntent());
            result.put("openedFromWake", wakeCommand != null);
            if (wakeCommand != null && !wakeCommand.isEmpty()) result.put("wakeCommand", wakeCommand);
            Float confidence = GitGudWakeService.consumeWakeConfidence(getActivity().getIntent());
            if (confidence != null && Float.isFinite(confidence)) result.put("wakeConfidence", confidence);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "").trim();
        if (text.isEmpty() || text.length() > TextToSpeech.getMaxSpeechInputLength()) {
            call.reject("Invalid speech output");
            return;
        }
        getActivity().runOnUiThread(() -> {
            finishSpeech(false);
            if (!requestSpeechFocus()) {
                call.reject("Audio focus is unavailable. Stop or pause other audio and try again.");
                return;
            }
            speechReply = call;
            utteranceSequence++;
            queuedSpeech = text;
            if (voice == null) {
                voice = new TextToSpeech(getContext(), status -> getActivity().runOnUiThread(() -> {
                    if (voice == null) return;
                    voiceReady = status == TextToSpeech.SUCCESS && useOfflineVoice();
                    if (voiceReady) {
                        voice.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                            @Override public void onStart(String id) {}
                            @Override public void onDone(String id) { finishUtterance(id, true); }
                            @Override public void onError(String id) { finishUtterance(id, false); }
                            @Override public void onStop(String id, boolean interrupted) { finishUtterance(id, false); }
                        });
                        speakQueued();
                    } else {
                        voice.shutdown();
                        voice = null;
                        finishSpeech(false);
                    }
                }));
            } else {
                speakQueued();
            }
        });
    }

    private void finishUtterance(String id, boolean done) {
        getActivity().runOnUiThread(() -> {
            if (String.valueOf(utteranceSequence).equals(id)) finishSpeech(done);
        });
    }

    private void finishSpeech(boolean done) {
        queuedSpeech = null;
        PluginCall reply = speechReply;
        speechReply = null;
        abandonSpeechFocus();
        if (reply == null) return;
        if (done) reply.resolve(); else reply.reject("Speech output stopped or unavailable");
    }

    private boolean requestSpeechFocus() {
        if (audioManager == null) audioManager = (AudioManager) getContext().getSystemService(android.content.Context.AUDIO_SERVICE);
        return audioManager != null && audioManager.requestAudioFocus(speechFocusListener, AudioManager.STREAM_MUSIC,
            AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }

    private void abandonSpeechFocus() {
        if (audioManager != null) audioManager.abandonAudioFocus(speechFocusListener);
    }

    private static Locale commandLanguage() {
        Locale locale = Locale.getDefault();
        return "en".equals(locale.getLanguage()) ? locale : Locale.US;
    }

    private boolean useOfflineVoice() {
        var voices = voice.getVoices();
        if (voices == null) return false;
        var selected = voices.stream()
            .filter(candidate -> !candidate.isNetworkConnectionRequired() &&
                "en".equals(candidate.getLocale().getLanguage()) &&
                !candidate.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED))
            .min(java.util.Comparator.comparing(candidate -> !commandLanguage().equals(candidate.getLocale())));
        return selected.isPresent() && voice.setVoice(selected.get()) == TextToSpeech.SUCCESS;
    }

    private void speakQueued() {
        if (!voiceReady || queuedSpeech == null) return;
        String text = queuedSpeech;
        queuedSpeech = null;
        if (voice.speak(text, TextToSpeech.QUEUE_FLUSH, null, String.valueOf(utteranceSequence)) == TextToSpeech.ERROR) {
            finishSpeech(false);
        }
    }

    @PluginMethod
    public void stopSpeaking(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            finishSpeech(false);
            if (voiceReady) voice.stop();
            call.resolve();
        });
    }

    @PluginMethod
    public void listen(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (pending != null) {
                call.reject("Already listening");
                return;
            }
            pending = call;
            if (GitGudWakeService.pauseForCommand(getContext())) {
                // Release the wake detector's AudioRecord before starting dictation.
                new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> requestCommandMic(call), 250);
            } else requestCommandMic(call);
        });
    }

    @PluginMethod
    public void finishListening(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (pending == null || recognizer == null) {
                call.reject("Not listening");
                return;
            }
            try {
                recognizer.stopListening();
                call.resolve();
            } catch (RuntimeException error) {
                call.reject("Could not finish speech recognition");
            }
        });
    }

    private void requestCommandMic(PluginCall call) {
        if (pending != call) return;
        if (getPermissionState("mic") != PermissionState.GRANTED) {
            requestPermissionForAlias("mic", call, "afterPermission");
        } else afterPermission(call);
    }

    @PermissionCallback
    private void afterPermission(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (pending != call) return;
            if (getPermissionState("mic") != PermissionState.GRANTED) {
                finish(null, "Microphone permission denied");
                return;
            }
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
                !SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext())) {
                finish(null, "On-device speech recognition unavailable. You can still type commands.");
                return;
            }
            try {
                recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
                recognizer.setRecognitionListener(new RecognitionListener() {
                    public void onReadyForSpeech(Bundle params) {}
                    public void onBeginningOfSpeech() { notifyListeners("speechActivity", new JSObject()); }
                    public void onRmsChanged(float rms) {}
                    public void onBufferReceived(byte[] buffer) {}
                    public void onEndOfSpeech() {}
                    public void onPartialResults(Bundle results) {
                        notifyListeners("speechActivity", new JSObject());
                        ArrayList<String> partial = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                        if (partial != null && !partial.isEmpty()) {
                            JSObject event = new JSObject();
                            event.put("transcript", partial.get(0));
                            notifyListeners("speechPartial", event);
                        }
                    }
                    public void onEvent(int type, Bundle params) {}
                    public void onError(int code) {
                        if (pending != call) return;
                        switch (code) {
                            case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED:
                            case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE:
                                finish(null, "Install or enable offline English speech in Android settings, then try again.");
                                break;
                            case SpeechRecognizer.ERROR_NO_MATCH:
                                finish(null, "no-match");
                                break;
                            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                                finish(null, "no-speech");
                                break;
                            default:
                                finish(null, "On-device speech recognition failed (" + code + "). You can still type commands.");
                        }
                    }
                    public void onResults(Bundle results) {
                        if (pending != call) return;
                        ArrayList<String> words = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                        float[] scores = results.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES);
                        finish(words == null || words.isEmpty() ? null : words.get(0), "No speech recognized",
                            scores != null && scores.length > 0 ? scores[0] : null);
                    }
                });
                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, commandLanguage().toLanguageTag());
                intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1400L);
                intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 900L);
                recognizer.startListening(intent);
            } catch (RuntimeException error) {
                finish(null, "On-device speech recognition unavailable. You can still type commands.");
            }
        });
    }

    private void finish(String transcript, String error) {
        finish(transcript, error, null);
    }

    private void finish(String transcript, String error, Float confidence) {
        PluginCall call = pending;
        pending = null;
        if (recognizer != null) {
            recognizer.destroy();
            recognizer = null;
        }
        if (call == null) return;
        if (transcript == null) call.reject(error);
        else {
            JSObject data = new JSObject();
            data.put("transcript", transcript);
            if (confidence != null && Float.isFinite(confidence)) data.put("confidence", confidence);
            call.resolve(data);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            finish(null, "Listening stopped");
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        getActivity().runOnUiThread(() -> {
            finish(null, "Listening stopped");
            finishSpeech(false);
            if (voice != null) {
                voice.shutdown();
                voice = null;
            }
            voiceReady = false;
        });
    }
}
