package app.imhere;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Looper;

/**
 * Reads the location while sharing is on, even with the screen off. Android requires the
 * notification, so you can always see that your location is being shared.
 */
public class LocationService extends Service implements LocationListener {
    interface Listener {
        void onLocation(Location location);
    }

    static Listener listener;
    private static final String CHANNEL = "sharing";
    private boolean running;
    private Location last;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Location sharing", NotificationManager.IMPORTANCE_LOW);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        Notification notification = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat)
                .setContentTitle("I'm-Here is sharing your location")
                .setContentText("Your partner can see where you are. Tap to open and pause.")
                .setContentIntent(open)
                .setOngoing(true)
                .build();
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(1, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
        } else {
            startForeground(1, notification);
        }

        LocationManager manager = getSystemService(LocationManager.class);
        manager.removeUpdates(this);
        try {
            for (String provider : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
                if (manager.getAllProviders().contains(provider)) {
                    manager.requestLocationUpdates(provider, 10000, 0, this, Looper.getMainLooper());
                }
            }
            running = true;
        } catch (SecurityException error) {
            stopSelf();
        }
        // Send the latest known position again right away, for example after logging in.
        if (running && last != null && listener != null) listener.onLocation(last);
        return START_NOT_STICKY;
    }

    @Override
    public void onLocationChanged(Location location) {
        // Skip a rough network fix that arrives just after a much better GPS one.
        if (last != null && location.getAccuracy() > last.getAccuracy() * 2
                && location.getTime() - last.getTime() < 60000) return;
        last = location;
        if (listener != null) listener.onLocation(location);
    }

    // Needed on older Android versions.
    @Override
    public void onStatusChanged(String provider, int status, Bundle extras) {
    }

    @Override
    public void onProviderEnabled(String provider) {
    }

    @Override
    public void onProviderDisabled(String provider) {
    }

    @Override
    public void onTaskRemoved(Intent root) {
        // Swiping the app away closes the page that uploads the location, so stop honestly.
        stopSelf();
    }

    @Override
    public void onDestroy() {
        getSystemService(LocationManager.class).removeUpdates(this);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
