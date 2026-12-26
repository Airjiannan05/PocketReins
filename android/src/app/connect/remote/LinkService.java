package app.connect.remote;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/** Keeps the page and its connection awake in the background. Android requires a lasting notification for that. */
public final class LinkService extends Service {
    private static final int ID=5;
    private static LinkService running;
    private static boolean lost,starting,unwanted;

    // All of these run on the main thread.
    /** Has to be called while the app is in front: Android refuses later starts. */
    static void keep(Context context,boolean isLost) {
        lost=isLost;
        if (running!=null) {
            context.getSystemService(NotificationManager.class).notify(ID,running.notice());
            return;
        }
        unwanted=false;
        if (starting) return;
        try {
            context.startForegroundService(new Intent(context,LinkService.class));
            starting=true;
        } catch (RuntimeException ignored) {}
    }
    /** After a change of the language. */
    static void refresh(Context context) {if (running!=null) keep(context,lost);}
    static void end(Context context) {
        // Stopped before it has shown its notification, Android would close the whole app.
        if (starting) unwanted=true;
        else {
            running=null;
            context.stopService(new Intent(context,LinkService.class));
        }
    }
    private Notification notice() {
        PendingIntent open=PendingIntent.getActivity(this,0,new Intent(this,MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP),PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this,"link").setSmallIcon(android.R.drawable.stat_notify_sync_noanim)
            .setContentTitle("PocketReins").setOngoing(true).setShowWhen(false).setOnlyAlertOnce(true).setContentIntent(open)
            .setContentText(lost ? MainActivity.say(this,"和电脑的连接中断，正在重连","Connection to the computer lost, reconnecting") :
                MainActivity.say(this,"已连接电脑，任务有结果时会通知你","Connected. You will hear when a task has news")).build();
    }
    @Override public int onStartCommand(Intent intent,int flags,int id) {
        MainActivity.prepareNotices(this);
        try {
            if (Build.VERSION.SDK_INT>=29) startForeground(ID,notice(),ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE);
            else startForeground(ID,notice());
            running=this;
        } catch (RuntimeException e) {stopSelf();}
        starting=false;
        if (unwanted) stopSelf();
        // Without the page there is nothing to keep, so the system must not bring back the service alone.
        return START_NOT_STICKY;
    }
    @Override public void onTaskRemoved(Intent intent) {stopSelf();}
    @Override public void onDestroy() {
        // Another one may already have taken over.
        if (running==this) running=null;
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) {return null;}
}
