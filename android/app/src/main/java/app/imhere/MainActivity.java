package app.imhere;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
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

    private WebHost host;
    private boolean asking;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        host = WebHost.get(this);
        host.attach(this);
        askPermissions();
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
        if (WebHost.wantsTracking(this)) {
            LocationService.start(this);
            if (code == ASK_PERMISSIONS) prepareTracking();
        }
    }

    /**
     * Sharing that survives closing the app and restarting the phone needs two more settings.
     * Each is explained and asked once.
     */
    void prepareTracking() {
        if (asking || isFinishing() || !has(Manifest.permission.ACCESS_FINE_LOCATION)) return;
        SharedPreferences prefs = getSharedPreferences("imhere", MODE_PRIVATE);

        if (Build.VERSION.SDK_INT >= 29 && !has(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
                && !prefs.getBoolean("askedBackground", false)) {
            prefs.edit().putBoolean("askedBackground", true).apply();
            explain("Keep sharing when the app is closed",
                    "On the next screen choose \"Allow all the time\". Your partner can then still see you after you close the app or restart your phone. Pause sharing to stop.",
                    () -> requestPermissions(new String[]{Manifest.permission.ACCESS_BACKGROUND_LOCATION}, ASK_BACKGROUND));
            return;
        }

        PowerManager power = getSystemService(PowerManager.class);
        if (!power.isIgnoringBatteryOptimizations(getPackageName()) && !prefs.getBoolean("askedBattery", false)) {
            prefs.edit().putBoolean("askedBattery", true).apply();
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
        // Going back hides the app instead of closing it.
        moveTaskToBack(true);
    }

    @Override
    protected void onDestroy() {
        host.detach(this);
        super.onDestroy();
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request == WebHost.PICK_FILE) host.filePicked(result, data);
    }
}
