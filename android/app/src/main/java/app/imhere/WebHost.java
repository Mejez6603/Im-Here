package app.imhere;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.MutableContextWrapper;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationManager;
import android.webkit.ConsoleMessage;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.util.Locale;

/**
 * Holds the one WebView that runs the website. It belongs to the app, not to a screen, so the
 * page keeps running (and uploading the location) after the app is swiped away.
 */
class WebHost {
    static final int PICK_FILE = 2;
    private static WebHost instance;

    WebView web;            // replaced if its process dies
    private final Context app;
    private final MutableContextWrapper context;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final String home;
    private final String host;
    private MainActivity activity;          // null while no screen is open
    private ValueCallback<Uri[]> filePicker;
    private boolean locationOk = true;  // what the page was last told
    private long crashedAt;
    private final Runnable retry = new Runnable() {
        @Override
        public void run() {
            if (instance == WebHost.this) web.loadUrl(home);
        }
    };
    // Location switched on or off in the phone's settings.
    private final BroadcastReceiver providers = new BroadcastReceiver() {
        @Override
        public void onReceive(Context any, Intent intent) {
            checkLocationState();
        }
    };
    String loadError;       // why the website could not be loaded, if it could not
    String pageError;       // the last error the website reported

    static WebHost get(Context any) {
        if (instance == null) instance = new WebHost(any.getApplicationContext());
        return instance;
    }

    /** Whether you chose to share your location. Remembered across restarts. */
    static boolean wantsTracking(Context context) {
        return context.getSharedPreferences("imhere", Context.MODE_PRIVATE).getBoolean("tracking", false);
    }

    private WebHost(Context application) {
        app = application;
        context = new MutableContextWrapper(application);
        home = app.getString(R.string.web_url);
        host = Uri.parse(home).getHost();

        Alerts.createChannels(app);
        app.registerReceiver(providers, new IntentFilter(LocationManager.PROVIDERS_CHANGED_ACTION));
        createWebView();
        web.loadUrl(home);
    }

    private void createWebView() {
        web = new WebView(context);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setUserAgentString(settings.getUserAgentString() + " ImHereApp/1");
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        web.addJavascriptInterface(new Bridge(), "ImHereNative");
        web.setWebViewClient(new Pages());
        web.setWebChromeClient(new Chrome());
    }

    // Without a screen the page has no size, which would confuse the map.
    void giveSize() {
        if (activity != null || web.getWidth() > 0) return;
        web.measure(View.MeasureSpec.makeMeasureSpec(1080, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(1920, View.MeasureSpec.EXACTLY));
        web.layout(0, 0, 1080, 1920);
    }

    void attach(MainActivity screen) {
        activity = screen;
        context.setBaseContext(screen);
        if (web.getParent() != null) ((ViewGroup) web.getParent()).removeView(web);
        screen.setContentView(web);
        web.requestLayout();
    }

    void detach(MainActivity screen) {
        if (activity != screen) return;
        activity = null;
        Alerts.screenVisible = false;
        if (filePicker != null) filePicker.onReceiveValue(null);
        filePicker = null;
        if (web.getParent() != null) ((ViewGroup) web.getParent()).removeView(web);
        context.setBaseContext(app);
        // Nothing to do in the background if you are not sharing.
        if (!wantsTracking(app)) destroy();
    }

    void reload() {
        main.removeCallbacks(retry);
        loadError = null;
        pageError = null;
        web.loadUrl(home);
    }

    void setVisible(boolean value) {
        Alerts.screenVisible = value;
    }

    /** Tells the page when the location cannot be read, and when it can again. */
    void checkLocationState() {
        boolean allowed = app.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || app.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        LocationManager manager = app.getSystemService(LocationManager.class);
        boolean ok = allowed && (manager.isProviderEnabled(LocationManager.GPS_PROVIDER)
                || manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER));
        if (ok && locationOk) return;
        locationOk = ok;
        web.evaluateJavascript("window.imHereLocationState&&window.imHereLocationState(" + ok + ")", null);
    }

    private void destroy() {
        main.removeCallbacksAndMessages(null);
        app.unregisterReceiver(providers);
        web.destroy();
        instance = null;
    }

    void onLocation(Location location) {
        int battery = app.getSystemService(BatteryManager.class).getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
        String script = String.format(Locale.US, "window.imHereLocation&&window.imHereLocation(%f,%f,%f,%d)",
                location.getLatitude(), location.getLongitude(), location.getAccuracy(), battery);
        web.evaluateJavascript(script, null);
    }

    void filePicked(int result, Intent data) {
        if (filePicker == null) return;
        filePicker.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        filePicker = null;
    }

    private void setTracking(boolean on) {
        app.getSharedPreferences("imhere", Context.MODE_PRIVATE).edit().putBoolean("tracking", on).apply();
        if (on) {
            if (activity != null) activity.prepareTracking();
            LocationService.start(app);
        } else {
            app.stopService(new Intent(app, LocationService.class));
            if (activity == null) main.post(() -> {
                if (activity == null && instance == this) destroy();
            });
        }
    }

    /** What the website can ask the app to do. */
    private class Bridge {
        @JavascriptInterface
        public void setTracking(boolean on) {
            main.post(() -> WebHost.this.setTracking(on));
        }

        @JavascriptInterface
        public void notify(String title, String text) {
            main.post(() -> Alerts.fromPage(app, title, text));
        }

        /** The build number, so the website can tell when a newer APK is out. */
        @JavascriptInterface
        @SuppressWarnings("deprecation")
        public int version() {
            try {
                return app.getPackageManager().getPackageInfo(app.getPackageName(), 0).versionCode;
            } catch (PackageManager.NameNotFoundException e) {
                return 0;
            }
        }

        @JavascriptInterface
        public String pushToken() {
            return Push.token(app);
        }

        @JavascriptInterface
        public void share(String text) {
            main.post(() -> {
                if (activity == null || text == null) return;
                Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
                try {
                    activity.startActivity(Intent.createChooser(send, null));
                } catch (ActivityNotFoundException ignored) {
                }
            });
        }
    }

    private class Pages extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (host.equals(request.getUrl().getHost())) return false;
            // Other links (map credits and so on) open in the normal browser.
            if (activity != null) {
                try {
                    activity.startActivity(new Intent(Intent.ACTION_VIEW, request.getUrl()));
                } catch (ActivityNotFoundException ignored) {
                }
            }
            return true;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (!request.isForMainFrame()) return;
            loadError = String.valueOf(error.getDescription());
            String page = "<meta name='viewport' content='width=device-width'>"
                    + "<body style='font-family:sans-serif;text-align:center;padding:60px 24px'>"
                    + "<h2>No connection</h2><p>Check your internet, then try again.</p>"
                    + "<p><a href='" + home + "'>Try again</a></p>";
            view.loadDataWithBaseURL(null, page, "text/html", "utf-8", null);
            // In the background nobody can tap "Try again", for example right after a restart.
            main.removeCallbacks(retry);
            main.postDelayed(retry, 30000);
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            // Also called for failed loads, so look for something only the real website has.
            view.evaluateJavascript("!!document.querySelector('#splash,#intro,section[id^=view-]')", result -> {
                if (view != web || !"true".equals(result)) return;
                loadError = null;
                main.removeCallbacks(retry);
                // A freshly loaded page assumes the location works.
                locationOk = true;
                checkLocationState();
                // The HTML can load while its scripts do not (weak signal). Then load it again.
                main.postDelayed(() -> {
                    if (view != web || instance != WebHost.this) return;
                    view.evaluateJavascript("window.imHereReady === true", ready -> {
                        if (view == web && "false".equals(ready)) web.loadUrl(home);
                    });
                }, 45000);
            });
        }

        // Android closed or crashed the page's process. Without this the whole app would crash.
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            if (view != web || instance != WebHost.this) return true;
            main.removeCallbacks(retry);
            if (web.getParent() != null) ((ViewGroup) web.getParent()).removeView(web);
            web.destroy();
            filePicker = null;
            loadError = null;
            pageError = "The page stopped and was restarted.";
            locationOk = true;
            createWebView();
            // Wait a little if it keeps happening.
            long now = SystemClock.elapsedRealtime();
            if (crashedAt != 0 && now - crashedAt < 30000) main.postDelayed(retry, 10000);
            else web.loadUrl(home);
            crashedAt = now;
            if (activity != null) activity.webRebuilt();
            else giveSize();
            return true;
        }
    }

    private class Chrome extends WebChromeClient {
        @Override
        public boolean onConsoleMessage(ConsoleMessage message) {
            if (message.messageLevel() == ConsoleMessage.MessageLevel.ERROR) pageError = message.message();
            return false;
        }

        // "Disconnect?" and similar questions need a real screen to appear on.
        @Override
        public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
            if (activity == null) {
                result.cancel();
                return true;
            }
            new AlertDialog.Builder(activity)
                    .setMessage(message)
                    .setPositiveButton("OK", (dialog, which) -> result.confirm())
                    .setNegativeButton("Cancel", (dialog, which) -> result.cancel())
                    .setOnCancelListener(dialog -> result.cancel())
                    .show();
            return true;
        }

        @Override
        public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
            callback.invoke(origin, host.equals(Uri.parse(origin).getHost()), false);
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            Activity screen = activity;
            if (screen == null) return false;
            if (filePicker != null) filePicker.onReceiveValue(null);
            filePicker = callback;
            try {
                screen.startActivityForResult(params.createIntent(), PICK_FILE);
            } catch (ActivityNotFoundException error) {
                filePicker = null;
                return false;
            }
            return true;
        }
    }
}
