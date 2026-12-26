package app.imhere;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

/**
 * Reads the location while sharing is on, even with the app closed. Android requires the
 * notification, so you can always see that your location is being shared.
 */
public class LocationService extends Service implements LocationListener {
    private static final String CHANNEL = "sharing";
    private PowerManager.WakeLock awake;
    private Location last;

    static void start(Context context) {
        if (context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED
                && context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            return;
        }
        try {
            context.startForegroundService(new Intent(context, LocationService.class));
        } catch (IllegalStateException | SecurityException error) {
            // Android does not allow it from the background right now. Opening the app tries again.
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "imhere:upload");
        awake.setReferenceCounted(false);
    }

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
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(1, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            } else {
                startForeground(1, notification);
            }
        } catch (IllegalStateException | SecurityException error) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!WebHost.wantsTracking(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        // Loads the website if the app was closed, so there is something to upload with.
        WebHost.get(this).giveSize();

        LocationManager manager = getSystemService(LocationManager.class);
        manager.removeUpdates(this);
        try {
            for (String provider : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
                if (manager.getAllProviders().contains(provider)) {
                    manager.requestLocationUpdates(provider, 10000, 0, this, Looper.getMainLooper());
                }
            }
        } catch (SecurityException error) {
            stopSelf();
            return START_NOT_STICKY;
        }
        // Send the latest known position again right away, for example after logging in.
        if (last != null) WebHost.get(this).onLocation(last);
        // If Android closes the app to free memory, start it again.
        return START_STICKY;
    }

    @Override
    public void onLocationChanged(Location location) {
        // Skip a rough network fix that arrives just after a much better GPS one.
        if (last != null && location.getAccuracy() > last.getAccuracy() * 2
                && location.getTime() - last.getTime() < 60000) return;
        last = location;
        // Stay awake long enough for the page to upload it.
        awake.acquire(5000);
        WebHost.get(this).onLocation(location);
    }

    // Needed on older Android versions.
    @Override
    public void onStatusChanged(String provider, int status, Bundle extras) {
    }

    @Override
    public void onProviderEnabled(String provider) {
        WebHost.get(this).checkLocationState();
    }

    @Override
    public void onProviderDisabled(String provider) {
        WebHost.get(this).checkLocationState();
    }

    @Override
    public void onDestroy() {
        getSystemService(LocationManager.class).removeUpdates(this);
        if (awake.isHeld()) awake.release();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
