package com.gary0172.twstockai;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import androidx.core.app.NotificationCompat;

/**
 * AI 分析期間的前景服務：
 * - 常駐通知讓系統知道 App 正在工作，螢幕鎖定後不會切斷網路
 * - 持有 CPU 喚醒鎖與 Wi-Fi 鎖，避免休眠中斷與本地 AI 的連線
 */
public class AiForegroundService extends Service {
    static final String CH_RUN = "ai_running";
    static final String CH_DONE = "ai_done";
    static final int ID_RUN = 7101;
    static final int ID_DONE = 7102;

    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;

    static void ensureChannels(Context ctx) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CH_RUN, "AI 分析進行中", NotificationManager.IMPORTANCE_LOW));
        nm.createNotificationChannel(new NotificationChannel(CH_DONE, "AI 分析完成", NotificationManager.IMPORTANCE_DEFAULT));
    }

    static PendingIntent openApp(Context ctx, String route) {
        Intent i = new Intent(ctx, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (route != null) i.putExtra("route", route);
        return PendingIntent.getActivity(ctx, route == null ? 0 : route.hashCode(), i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static Notification running(Context ctx, String text) {
        return new NotificationCompat.Builder(ctx, CH_RUN)
                .setSmallIcon(android.R.drawable.stat_notify_sync)
                .setContentTitle("台股 AI")
                .setContentText(text)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setProgress(0, 0, true)
                .setContentIntent(openApp(ctx, null))
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        ensureChannels(this);
        String text = intent != null && intent.getStringExtra("text") != null ? intent.getStringExtra("text") : "AI 分析中…";
        Notification n = running(this, text);
        if (Build.VERSION.SDK_INT >= 29) startForeground(ID_RUN, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        else startForeground(ID_RUN, n);
        if (wakeLock == null) {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "twstockai:ai");
            wakeLock.acquire(30 * 60 * 1000L); // 最長 30 分鐘，避免忘記釋放
        }
        if (wifiLock == null) {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
            int mode = Build.VERSION.SDK_INT >= 29 ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
            wifiLock = wm.createWifiLock(mode, "twstockai:ai");
            wifiLock.acquire();
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
        wakeLock = null;
        wifiLock = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
