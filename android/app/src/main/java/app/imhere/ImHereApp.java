package app.imhere;

import android.app.Application;

/** Runs first, also when a push notification starts the app. */
public class ImHereApp extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        Push.start(this);
    }
}
