package com.gitgud.app;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.Locale;

@CapacitorPlugin(name = "GitGudSpeech", permissions = {
    @Permission(alias = "mic", strings = {Manifest.permission.RECORD_AUDIO})
})
public class GitGudSpeech extends Plugin {
    private SpeechRecognizer recognizer;
    private PluginCall pending;
    private TextToSpeech voice;
    private boolean voiceReady;
    private String queuedSpeech;

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "").trim();
        if (text.isEmpty() || text.length() > TextToSpeech.getMaxSpeechInputLength()) {
            call.reject("Invalid speech output");
            return;
        }
        getActivity().runOnUiThread(() -> {
            queuedSpeech = text;
            if (voice == null) {
                voice = new TextToSpeech(getContext(), status -> getActivity().runOnUiThread(() -> {
                    if (voice == null) return;
                    voiceReady = status == TextToSpeech.SUCCESS && useOfflineVoice();
                    if (voiceReady) {
                        speakQueued();
                    } else {
                        voice.shutdown();
                        voice = null;
                        queuedSpeech = null;
                    }
                }));
            } else {
                speakQueued();
            }
            call.resolve();
        });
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
        voice.speak(queuedSpeech, TextToSpeech.QUEUE_FLUSH, null, "gitgud-assistant");
        queuedSpeech = null;
    }

    @PluginMethod
    public void stopSpeaking(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            queuedSpeech = null;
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
            if (getPermissionState("mic") != PermissionState.GRANTED) {
                requestPermissionForAlias("mic", call, "afterPermission");
            } else {
                afterPermission(call);
            }
        });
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
                    public void onBeginningOfSpeech() {}
                    public void onRmsChanged(float rms) {}
                    public void onBufferReceived(byte[] buffer) {}
                    public void onEndOfSpeech() {}
                    public void onPartialResults(Bundle results) {}
                    public void onEvent(int type, Bundle params) {}
                    public void onError(int code) {
                        if (pending != call) return;
                        switch (code) {
                            case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED:
                            case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE:
                                finish(null, "Install or enable offline English speech in Android settings, then try again.");
                                break;
                            case SpeechRecognizer.ERROR_NO_MATCH:
                            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                                finish(null, "I didn’t catch that. Try speaking again.");
                                break;
                            default:
                                finish(null, "On-device speech recognition failed (" + code + "). You can still type commands.");
                        }
                    }
                    public void onResults(Bundle results) {
                        if (pending != call) return;
                        ArrayList<String> words = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                        finish(words == null || words.isEmpty() ? null : words.get(0), "No speech recognized");
                    }
                });
                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, commandLanguage().toLanguageTag());
                recognizer.startListening(intent);
            } catch (RuntimeException error) {
                finish(null, "On-device speech recognition unavailable. You can still type commands.");
            }
        });
    }

    private void finish(String transcript, String error) {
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
            queuedSpeech = null;
            if (voice != null) {
                voice.shutdown();
                voice = null;
            }
            voiceReady = false;
        });
    }
}
