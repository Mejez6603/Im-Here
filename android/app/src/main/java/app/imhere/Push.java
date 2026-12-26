package app.imhere;

import android.content.Context;

import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.messaging.FirebaseMessaging;

/** Firebase Cloud Messaging, set up from string resources. Off while they are empty. */
final class Push {
    private Push() {
    }

    private static boolean configured(Context context) {
        return !context.getString(R.string.fcm_app_id).isEmpty()
                && !context.getString(R.string.fcm_api_key).isEmpty()
                && !context.getString(R.string.fcm_project_id).isEmpty()
                && !context.getString(R.string.fcm_sender_id).isEmpty();
    }

    static void start(Context context) {
        if (!configured(context)) return;
        try {
            if (FirebaseApp.getApps(context).isEmpty()) {
                FirebaseApp.initializeApp(context, new FirebaseOptions.Builder()
                        .setApplicationId(context.getString(R.string.fcm_app_id))
                        .setApiKey(context.getString(R.string.fcm_api_key))
                        .setProjectId(context.getString(R.string.fcm_project_id))
                        .setGcmSenderId(context.getString(R.string.fcm_sender_id))
                        .build());
            }
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
                if (task.isSuccessful()) save(context, task.getResult());
            });
        } catch (RuntimeException error) {
            // Wrong values or no Google Play services: the app works without push.
        }
    }

    static void save(Context context, String token) {
        context.getSharedPreferences("imhere", Context.MODE_PRIVATE).edit().putString("pushToken", token).apply();
    }

    /** This phone's push address, or "" if there is none (yet). */
    static String token(Context context) {
        if (!configured(context)) return "";
        return context.getSharedPreferences("imhere", Context.MODE_PRIVATE).getString("pushToken", "");
    }
}
