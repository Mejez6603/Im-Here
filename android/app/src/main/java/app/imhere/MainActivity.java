package app.imhere;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.TextView;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;

import java.util.ArrayList;
import java.util.List;

/**
 * The screen. The whole app is the I'm-Here website (held by WebHost), so updating the website
 * updates the app. The native part only adds what a browser cannot do: keep sending the
 * location while the app is closed, and show notifications.
 */
public class MainActivity extends Activity {
    private static final int ASK_PERMISSIONS = 1;
    private static final int ASK_BACKGROUND = 3;
    private static final long ASK_AGAIN_AFTER = 3L * 24 * 60 * 60 * 1000;

    private WebHost host;
    private boolean asking;
    private final Handler main = new Handler(Looper.getMainLooper());
    private TextView cover;         // shown until the website is on screen
    private long coveredSince;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        host = WebHost.get(this);
        host.attach(this);
        showCover();
        askPermissions();
    }

    // The app's own loading screen, so a page that fails is never just a blank screen.
    private void showCover() {
        cover = new TextView(this);
        cover.setBackground(new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[]{0xffff4d7d, 0xff8b5cf6}));
        cover.setTextColor(Color.WHITE);
        cover.setTextSize(18);
        cover.setGravity(Gravity.CENTER);
        cover.setPadding(60, 60, 60, 60);
        cover.setText("Opening I\u2019m-Here\u2026");
        addContentView(cover, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        coveredSince = SystemClock.elapsedRealtime();
        checkPage();
    }

    private void checkPage() {
        if (cover == null) return;
        // The "No connection" page explains itself.
        if (host.loadError != null) {
            removeCover();
            return;
        }
        host.web.evaluateJavascript("[].some.call(document.querySelectorAll("
                + "\"#splash,#intro,section[id^=view-]\"),function(e){return !e.hidden})", result -> {
            if (cover == null) return;
            if ("true".equals(result)) {
                removeCover();
                return;
            }
            if (SystemClock.elapsedRealtime() - coveredSince > 15000) explainBlank();
            main.postDelayed(this::checkPage, 500);
        });
    }

    private void explainBlank() {
        PackageInfo engine = WebView.getCurrentWebViewPackage();
        cover.setText("The page has not appeared yet.\n\nTap to try again.\n\n"
                + "Please send a screenshot of this:\n"
                + "Android " + Build.VERSION.RELEASE + ", " + Build.MANUFACTURER + " " + Build.MODEL + "\n"
                + "WebView " + (engine == null ? "not found" : engine.versionName) + "\n"
                + (host.pageError == null ? "No error reported." : host.pageError));
        cover.setOnClickListener(view -> {
            coveredSince = SystemClock.elapsedRealtime();
            cover.setText("Opening I\u2019m-Here\u2026");
            cover.setOnClickListener(null);
            host.reload();
        });
    }

    /** The WebView was replaced after it crashed: put the new one on screen. */
    void webRebuilt() {
        main.removeCallbacksAndMessages(null);
        if (cover != null) removeCover();
        host.attach(this);
        showCover();
    }

    private void removeCover() {
        ((ViewGroup) cover.getParent()).removeView(cover);
        cover = null;
    }

    private boolean has(String permission) {
        return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    private void askPermissions() {
        List<String> missing = new ArrayList<>();
        if (!has(Manifest.permission.ACCESS_FINE_LOCATION)) {
            missing.add(Manifest.permission.ACCESS_FINE_LOCATION);
            missing.add(Manifest.permission.ACCESS_COARSE_LOCATION);
        }
        if (Build.VERSION.SDK_INT >= 33 && !has(Manifest.permission.POST_NOTIFICATIONS)) {
            missing.add(Manifest.permission.POST_NOTIFICATIONS);
        }
        if (!missing.isEmpty()) requestPermissions(missing.toArray(new String[0]), ASK_PERMISSIONS);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        host.checkLocationState();
        if (WebHost.wantsTracking(this)) {
            LocationService.start(this);
            if (code == ASK_PERMISSIONS) prepareTracking();
        }
    }

    /**
     * Sharing that survives closing the app and restarting the phone needs two more settings.
     * Each is explained first, and asked again a few days later until it is granted.
     */
    void prepareTracking() {
        if (asking || isFinishing() || !has(Manifest.permission.ACCESS_FINE_LOCATION)) return;
        SharedPreferences prefs = getSharedPreferences("imhere", MODE_PRIVATE);

        if (Build.VERSION.SDK_INT >= 29 && !has(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
                && due(prefs, "askedBackgroundAt")) {
            prefs.edit().putLong("askedBackgroundAt", System.currentTimeMillis()).apply();
            explain("Keep sharing when the app is closed",
                    "On the next screen choose \"Allow all the time\". Your partner can then still see you after you close the app or restart your phone. Pause sharing to stop.",
                    () -> requestPermissions(new String[]{Manifest.permission.ACCESS_BACKGROUND_LOCATION}, ASK_BACKGROUND));
            return;
        }

        PowerManager power = getSystemService(PowerManager.class);
        if (!power.isIgnoringBatteryOptimizations(getPackageName()) && due(prefs, "askedBatteryAt")) {
            prefs.edit().putLong("askedBatteryAt", System.currentTimeMillis()).apply();
            explain("Stop the phone from closing I'm-Here",
                    "Allow the app to run in the background, so battery saving does not stop your sharing.",
                    () -> {
                        try {
                            startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                                    Uri.parse("package:" + getPackageName())));
                        } catch (ActivityNotFoundException ignored) {
                        }
                    });
        }
    }

    private boolean due(SharedPreferences prefs, String key) {
        return System.currentTimeMillis() - prefs.getLong(key, 0) > ASK_AGAIN_AFTER;
    }

    private void explain(String title, String message, Runnable then) {
        asking = true;
        new AlertDialog.Builder(this)
                .setTitle(title)
                .setMessage(message)
                .setPositiveButton("Continue", (dialog, which) -> then.run())
                .setNegativeButton("Not now", null)
                .setOnDismissListener(dialog -> asking = false)
                .show();
    }

    @Override
    protected void onResume() {
        super.onResume();
        host.setVisible(true);
        host.checkLocationState();
        if (WebHost.wantsTracking(this)) {
            LocationService.start(this);
            prepareTracking();
        }
    }

    @Override
    protected void onStop() {
        super.onStop();
        host.setVisible(false);
    }

    @Override
    public void onBackPressed() {
        // The page may close something first. Otherwise going back hides the app instead of closing it.
        if (cover != null) {
            moveTaskToBack(true);
            return;
        }
        host.web.evaluateJavascript("window.imHereBack && window.imHereBack()", result -> {
            if (!"true".equals(result)) moveTaskToBack(true);
        });
    }

    @Override
    protected void onDestroy() {
        main.removeCallbacksAndMessages(null);
        cover = null;
        host.detach(this);
        super.onDestroy();
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request == WebHost.PICK_FILE) host.filePicked(result, data);
    }
}
