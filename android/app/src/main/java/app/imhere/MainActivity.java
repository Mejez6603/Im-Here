package app.imhere;

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.Location;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * The whole app is the I'm-Here website in a full-screen WebView, so updating the website
 * updates the app. The native part only adds what a browser cannot do: keep sending the
 * location while the screen is off, and show notifications.
 */
public class MainActivity extends Activity implements LocationService.Listener {
    private static final int ASK_PERMISSIONS = 1;
    private static final int PICK_FILE = 2;
    private static final String ALERTS = "alerts";

    private WebView web;
    private String home;
    private String host;
    private ValueCallback<Uri[]> filePicker;
    private boolean wantsTracking;
    private boolean visible;
    private int notificationId = 100;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        home = getString(R.string.web_url);
        host = Uri.parse(home).getHost();

        NotificationChannel channel = new NotificationChannel(ALERTS, "Messages and alerts", NotificationManager.IMPORTANCE_HIGH);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);

        web = new WebView(this);
        setContentView(web);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setUserAgentString(settings.getUserAgentString() + " ImHereApp/1");
        // Keep the page alive in the background, so it can still upload the location.
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        web.addJavascriptInterface(new Bridge(), "ImHereNative");
        web.setWebViewClient(new Pages());
        web.setWebChromeClient(new Chrome());

        LocationService.listener = this;
        askPermissions();
        web.loadUrl(home);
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
        applyTracking();
    }

    private void applyTracking() {
        Intent service = new Intent(this, LocationService.class);
        boolean allowed = has(Manifest.permission.ACCESS_FINE_LOCATION) || has(Manifest.permission.ACCESS_COARSE_LOCATION);
        if (!wantsTracking || !allowed) {
            stopService(service);
            return;
        }
        try {
            startForegroundService(service);
        } catch (IllegalStateException error) {
            // Android does not allow starting it from the background. onResume tries again.
        }
    }

    @Override
    public void onLocation(Location location) {
        int battery = getSystemService(BatteryManager.class).getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
        String script = String.format(Locale.US, "window.imHereLocation&&window.imHereLocation(%f,%f,%f,%d)",
                location.getLatitude(), location.getLongitude(), location.getAccuracy(), battery);
        web.post(() -> web.evaluateJavascript(script, null));
    }

    @Override
    protected void onResume() {
        super.onResume();
        visible = true;
        applyTracking();
    }

    @Override
    protected void onStop() {
        super.onStop();
        visible = false;
    }

    @Override
    public void onBackPressed() {
        // Going back hides the app instead of closing it, so sharing carries on.
        moveTaskToBack(true);
    }

    @Override
    protected void onDestroy() {
        LocationService.listener = null;
        stopService(new Intent(this, LocationService.class));
        web.destroy();
        super.onDestroy();
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request != PICK_FILE || filePicker == null) return;
        filePicker.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        filePicker = null;
    }

    /** What the website can ask the app to do. */
    private class Bridge {
        @JavascriptInterface
        public void setTracking(boolean on) {
            runOnUiThread(() -> {
                wantsTracking = on;
                applyTracking();
            });
        }

        @JavascriptInterface
        public void notify(String title, String text) {
            runOnUiThread(() -> {
                if (visible) return;
                PendingIntent open = PendingIntent.getActivity(MainActivity.this, 0,
                        new Intent(MainActivity.this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
                Notification notification = new Notification.Builder(MainActivity.this, ALERTS)
                        .setSmallIcon(R.drawable.ic_stat)
                        .setContentTitle(title)
                        .setContentText(text)
                        .setContentIntent(open)
                        .setAutoCancel(true)
                        .build();
                getSystemService(NotificationManager.class).notify(notificationId++, notification);
            });
        }
    }

    private class Pages extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (host.equals(request.getUrl().getHost())) return false;
            // Other links (map credits and so on) open in the normal browser.
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, request.getUrl()));
            } catch (ActivityNotFoundException ignored) {
            }
            return true;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (!request.isForMainFrame()) return;
            String page = "<meta name='viewport' content='width=device-width'>"
                    + "<body style='font-family:sans-serif;text-align:center;padding:60px 24px'>"
                    + "<h2>No connection</h2><p>Check your internet, then try again.</p>"
                    + "<p><a href='" + home + "'>Try again</a></p>";
            view.loadDataWithBaseURL(null, page, "text/html", "utf-8", null);
        }
    }

    private class Chrome extends WebChromeClient {
        @Override
        public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
            callback.invoke(origin, host.equals(Uri.parse(origin).getHost()), false);
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (filePicker != null) filePicker.onReceiveValue(null);
            filePicker = callback;
            try {
                startActivityForResult(params.createIntent(), PICK_FILE);
            } catch (ActivityNotFoundException error) {
                filePicker = null;
                return false;
            }
            return true;
        }
    }
}
