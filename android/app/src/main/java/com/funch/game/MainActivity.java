package com.funch.game;

import android.media.AudioManager;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // The app update (AppUpdatePlugin): plugins in this app are registered before the bridge starts.
        registerPlugin(AppUpdatePlugin.class);
        super.onCreate(savedInstanceState);
        // The phone's volume keys change the game's sound (its music and effects), not the ringer.
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        EdgeToEdge.enable(this);
        hideSystemBars();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            hideSystemBars();
        }
    }

    /**
     * Full-screen play: the status and navigation bars stay hidden. A swipe from an edge shows them
     * for a moment over the game (they hide again by themselves), so the game never changes size.
     */
    private void hideSystemBars() {
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        controller.hide(WindowInsetsCompat.Type.systemBars());
    }
}
