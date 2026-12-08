package com.gitgud.app;

import android.content.Intent;
import android.net.Uri;
import android.content.pm.ApplicationInfo;
import android.webkit.CookieManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

@CapacitorPlugin(name = "GitGudApi")
public class GitGudApi extends Plugin {
    @PluginMethod
    public void openGoogleSignIn(PluginCall call) {
        String challenge = call.getString("challenge", "");
        URI origin = URI.create(getConfig().getString("origin", ""));
        if (!challenge.matches("[A-Za-z0-9_-]{43}") || !"https".equals(origin.getScheme()) || origin.getHost() == null) {
            call.reject("Invalid sign-in request");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                Uri url = Uri.parse(origin.resolve("/mobile-auth?challenge=" + challenge).toString());
                getActivity().startActivity(new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE));
                call.resolve();
            } catch (RuntimeException error) {
                call.reject("Could not open a browser for Google sign-in");
            }
        });
    }

    @PluginMethod
    public void clearSession(PluginCall call) {
        GitGudWakeService.disable(getContext());
        getActivity().runOnUiThread(() -> CookieManager.getInstance().removeAllCookies(removed -> {
            CookieManager.getInstance().flush();
            call.resolve();
        }));
    }

    @PluginMethod
    public void request(PluginCall call) {
        HttpURLConnection connection = null;
        try {
            URI origin = URI.create(getConfig().getString("origin", ""));
            String path = call.getString("path", "");
            URI target = origin.resolve(path).normalize();
            boolean debuggable = (getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
            if (!GitGudApiOriginPolicy.isAllowed(origin, debuggable) ||
                !origin.getAuthority().equals(target.getAuthority()) || !path.startsWith("/api/") ||
                !target.getPath().startsWith("/api/") || !origin.getScheme().equals(target.getScheme())) {
                call.reject("Invalid GitGud API destination");
                return;
            }
            connection = (HttpURLConnection) target.toURL().openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(45000);
            connection.setRequestMethod(call.getString("method", "GET"));
            CookieManager cookies = CookieManager.getInstance();
            String cookie = cookies.getCookie(target.toString());
            if (cookie != null) connection.setRequestProperty("Cookie", cookie);
            connection.setRequestProperty("Content-Type", "application/json");
            String account = call.getString("account");
            if (account != null) connection.setRequestProperty("X-GitGud-Account", account);
            if (call.getBoolean("approval", false)) connection.setRequestProperty("X-GitGud-Approval", "user");
            String body = call.getString("body");
            if (body != null) {
                connection.setDoOutput(true);
                try (OutputStream out = connection.getOutputStream()) {
                    out.write(body.getBytes(StandardCharsets.UTF_8));
                }
            }
            int status = connection.getResponseCode();
            for (Map.Entry<String, List<String>> header : connection.getHeaderFields().entrySet()) {
                if ("Set-Cookie".equalsIgnoreCase(header.getKey())) {
                    for (String value : header.getValue()) cookies.setCookie(target.toString(), value);
                    cookies.flush();
                }
            }
            try (InputStream input = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
                 ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                if (input != null) {
                    byte[] buffer = new byte[8192];
                    int count;
                    while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
                }
                JSObject response = new JSObject();
                response.put("status", status);
                response.put("body", output.toString("UTF-8"));
                call.resolve(response);
            }
        } catch (Exception error) {
            call.reject("GitGud connection failed");
        } finally {
            if (connection != null) connection.disconnect();
        }
    }
}
