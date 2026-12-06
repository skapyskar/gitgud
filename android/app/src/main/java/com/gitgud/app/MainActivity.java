package com.gitgud.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.webkit.PermissionRequest;
import android.view.ViewGroup;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent.hasExtra(GitGudWakeService.WAKE_TOKEN)) setIntent(intent);
    }

    private PermissionRequest pendingWebPermissionRequest;

    private final ActivityResultLauncher<String> micPermissionLauncher =
        registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> {
            if (pendingWebPermissionRequest != null) {
                if (granted) {
                    pendingWebPermissionRequest.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                } else {
                    pendingWebPermissionRequest.deny();
                }
                pendingWebPermissionRequest = null;
            }
        });

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(GitGudApi.class);
        registerPlugin(GitGudTheme.class);
        registerPlugin(GitGudSpeech.class);
        registerPlugin(GitGudOcr.class);
        registerPlugin(GitGudPlayback.class);
        registerPlugin(GitGudShare.class);
        super.onCreate(savedInstanceState);
        // Keep white system icons over the same surface as the native launch screen.
        int windowColor = ContextCompat.getColor(this, R.color.gitgud_window);
        EdgeToEdge.enable(this, SystemBarStyle.dark(windowColor), SystemBarStyle.dark(windowColor));
        getWindow().getDecorView().setBackgroundColor(windowColor);
        getWindow().setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING);

        if (getBridge() != null && getBridge().getWebView() != null) {
            var webView = getBridge().getWebView();
            webView.setBackgroundColor(windowColor);
            if (webView.getParent() instanceof android.view.View parent) parent.setBackgroundColor(windowColor);
            ViewCompat.setOnApplyWindowInsetsListener(webView, (view, insets) -> {
                var area = insets.getInsets(WindowInsetsCompat.Type.systemBars()
                    | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
                var params = (ViewGroup.MarginLayoutParams) view.getLayoutParams();
                if (params.leftMargin != area.left || params.topMargin != area.top ||
                    params.rightMargin != area.right || params.bottomMargin != area.bottom) {
                    params.setMargins(area.left, area.top, area.right, area.bottom);
                    view.setLayoutParams(params);
                }
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(webView);
            webView.setWebChromeClient(new com.getcapacitor.BridgeWebChromeClient(getBridge()) {
                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    runOnUiThread(() -> {
                        if (!"https://localhost".equals(request.getOrigin().toString().replaceAll("/$", ""))) {
                            request.deny();
                            return;
                        }
                        for (String res : request.getResources()) {
                            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                                        == PackageManager.PERMISSION_GRANTED) {
                                    request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                                } else {
                                    pendingWebPermissionRequest = request;
                                    micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO);
                                }
                                return;
                            }
                        }
                        request.deny();
                    });
                }
            });
        }
    }
}
