package com.gitgud.app;

import android.content.ComponentName;
import android.net.Uri;
import androidx.core.content.ContextCompat;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.Player;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.common.util.concurrent.ListenableFuture;
import java.util.ArrayList;

@CapacitorPlugin(name = "GitGudPlayback")
public final class GitGudPlayback extends Plugin {
    private ListenableFuture<MediaController> controller;
    private final Player.Listener playbackListener = new Player.Listener() {
        @Override public void onEvents(Player player, Player.Events events) {
            if (events.containsAny(Player.EVENT_PLAY_WHEN_READY_CHANGED, Player.EVENT_PLAYBACK_STATE_CHANGED,
                                    Player.EVENT_MEDIA_ITEM_TRANSITION, Player.EVENT_PLAYER_ERROR)) {
                notifyListeners("playbackChanged", playbackState(player));
            }
        }
    };

    @PluginMethod public void control(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            boolean connecting = controller == null;
            if (connecting) {
                var token = new SessionToken(getContext(), new ComponentName(getContext(), GitGudPlaybackService.class));
                controller = new MediaController.Builder(getContext(), token).buildAsync();
            }
            var connection = controller;
            if (connecting) {
                connection.addListener(() -> {
                    if (connection != controller) return;
                    try { connection.get().addListener(playbackListener); }
                    catch (Exception error) { controller = null; }
                }, ContextCompat.getMainExecutor(getContext()));
            }
            connection.addListener(() -> {
                try {
                    var player = connection.get();
                    String action = call.getString("action", "state");
                    if ("play".equals(action)) {
                        String asset = call.getString("asset", "");
                        if (!asset.matches("/audio/(music|ambience)/[a-zA-Z0-9._-]+\\.(m4a|mp3)")) {
                            call.reject("Invalid audio selection");
                            return;
                        }
                        var current = player.getCurrentMediaItem();
                        if (current == null || !asset.equals(current.mediaId)) {
                            var playlist = call.getArray("playlist");
                            var items = new ArrayList<MediaItem>();
                            int selected = -1;
                            if (playlist != null && playlist.length() <= 100 && asset.startsWith("/audio/music/")) {
                                for (int i = 0; i < playlist.length(); i++) {
                                    var row = playlist.optJSONObject(i);
                                    if (row == null) continue;
                                    var path = row.optString("src");
                                    if (!path.matches("/audio/music/[a-zA-Z0-9._-]+\\.(m4a|mp3)")) continue;
                                    if (asset.equals(path)) selected = items.size();
                                    items.add(item(path, row.optString("name", "GitGud Focus")));
                                }
                            }
                            if (selected == -1) {
                                player.setMediaItem(item(asset, call.getString("title", "GitGud Focus")));
                            } else {
                                player.setMediaItems(items, selected, 0);
                            }
                            player.prepare();
                        } else if (player.getPlaybackState() == Player.STATE_ENDED) {
                            player.seekToDefaultPosition();
                        }
                        player.setRepeatMode(asset.startsWith("/audio/ambience/") ? Player.REPEAT_MODE_ONE : Player.REPEAT_MODE_ALL);
                        player.play();
                    } else if ("pause".equals(action)) {
                        player.pause();
                    }
                    call.resolve(playbackState(player));
                } catch (Exception error) {
                    call.reject("Audio service could not connect");
                }
            }, ContextCompat.getMainExecutor(getContext()));
        });
    }

    private static JSObject playbackState(Player player) {
        var result = new JSObject();
        var media = player.getCurrentMediaItem();
        result.put("playing", player.getPlayWhenReady());
        result.put("asset", media == null ? "" : media.mediaId);
        result.put("ended", player.getPlaybackState() == Player.STATE_ENDED);
        result.put("failed", player.getPlayerError() != null);
        return result;
    }

    private static MediaItem item(String asset, String title) {
        return new MediaItem.Builder().setMediaId(asset)
            .setUri(Uri.parse("asset:///public" + asset))
            .setMediaMetadata(new MediaMetadata.Builder().setTitle(title).build())
            .build();
    }

    @Override protected void handleOnDestroy() {
        var connection = controller;
        controller = null;
        if (connection != null) MediaController.releaseFuture(connection);
    }
}
