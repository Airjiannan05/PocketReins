package app.connect.remote;

import android.app.*;
import android.content.*;
import android.content.pm.PackageInstaller;

/** Hears from the system how an update went. Not exported, so no other app can speak to it. */
public final class InstallReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context,Intent intent) {
        if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) {
            // The system closes the app to replace it and does not open it again.
            NotificationManager notices=context.getSystemService(NotificationManager.class);
            MainActivity.prepareNotices(context);
            PendingIntent open=PendingIntent.getActivity(context,0,new Intent(context,MainActivity.class),PendingIntent.FLAG_IMMUTABLE);
            notices.notify(2,new Notification.Builder(context,"status").setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle(MainActivity.say(context,"PocketReins 已更新","PocketReins is up to date"))
                .setContentText(MainActivity.say(context,"点此打开","Tap to open")).setAutoCancel(true).setContentIntent(open).build());
            return;
        }
        int status=intent.getIntExtra(PackageInstaller.EXTRA_STATUS,PackageInstaller.STATUS_FAILURE);
        if (status==PackageInstaller.STATUS_SUCCESS) return;
        if (status==PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm=intent.getParcelableExtra(Intent.EXTRA_INTENT);
            try {context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));}
            catch (RuntimeException e) {MainActivity.installResult("无法打开系统的安装界面");}
            return;
        }
        String detail=intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
        MainActivity.installResult(
            status==PackageInstaller.STATUS_FAILURE_ABORTED ? "已取消更新" :
            status==PackageInstaller.STATUS_FAILURE_STORAGE ? "手机存储空间不足，无法更新" :
            status==PackageInstaller.STATUS_FAILURE_BLOCKED ? "系统阻止了这次更新" :
            status==PackageInstaller.STATUS_FAILURE_CONFLICT ? "签名与已安装的 App 不一致，无法更新" :
            "更新失败"+(detail==null ? "" : ": "+detail));
    }
}
