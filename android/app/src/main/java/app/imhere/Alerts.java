package app.imhere;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;

/**
 * The notifications about your partner. The page and push use the same two IDs, so the same
 * news arriving both ways shows once.
 */
final class Alerts {
    private static final String MESSAGES = "alerts";
    private static final String SOS = "sos";
    private static final int MESSAGE_ID = 100;
    private static final int SOS_ID = 101;

    /** True while the app's screen can be seen. Nothing is shown then. */
    static volatile boolean screenVisible;

    private static long lastMessage;
    private static long lastSos;

    private Alerts() {
    }

    static void createChannels(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(
                new NotificationChannel(MESSAGES, "Messages and alerts", NotificationManager.IMPORTANCE_HIGH));
        NotificationChannel sos = new NotificationChannel(SOS, "SOS", NotificationManager.IMPORTANCE_HIGH);
        sos.enableVibration(true);
        sos.setVibrationPattern(new long[]{0, 1000, 500, 1000, 500, 1000, 500, 1000});
        sos.enableLights(true);
        manager.createNotificationChannel(sos);
    }

    static void fromPage(Context context, String title, String text) {
        show(context, text != null && text.startsWith("SOS"), title, text);
    }

    /** A push says only what kind of news it is and who it is from, never the content. */
    static void fromPush(Context context, String type, String sender) {
        if (type == null) return;
        String text;
        switch (type) {
            case "message": text = "Sent you a message"; break;
            case "photo": text = "Sent you a photo"; break;
            case "tap": text = "Sent you a Love Tap"; break;
            case "sos": text = "SOS! Open the app now."; break;
            case "here": text = "I'm here!"; break;
            case "place": text = "Arrived at or left a saved place"; break;
            default: return;
        }
        String title = sender == null || sender.isEmpty() ? context.getString(R.string.app_name) : sender;
        show(context, "sos".equals(type), title, text);
    }

    private static synchronized void show(Context context, boolean sos, String title, String text) {
        if (screenVisible) return;
        createChannels(context);
        // The second copy of the same news replaces the first without ringing again.
        long now = SystemClock.elapsedRealtime();
        long last = sos ? lastSos : lastMessage;
        if (sos) lastSos = now;
        else lastMessage = now;

        PendingIntent open = PendingIntent.getActivity(context, 0,
                new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE);
        Notification notification = new Notification.Builder(context, sos ? SOS : MESSAGES)
                .setSmallIcon(R.drawable.ic_stat)
                .setContentTitle(title)
                .setContentText(text)
                .setContentIntent(open)
                .setCategory(sos ? Notification.CATEGORY_ALARM : Notification.CATEGORY_MESSAGE)
                .setOnlyAlertOnce(last != 0 && now - last < 5000)
                .setAutoCancel(true)
                .build();
        context.getSystemService(NotificationManager.class).notify(sos ? SOS_ID : MESSAGE_ID, notification);
    }
}
