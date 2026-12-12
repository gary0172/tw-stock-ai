package com.gary0172.twstockai;

import android.Manifest;
import android.app.NotificationManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.view.WindowManager;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.util.Iterator;
import java.util.concurrent.ConcurrentHashMap;

import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/**
 * 原生橋接：
 * 1. request：AI API 請求，可選擇信任自簽 HTTPS 憑證（僅用於使用者自架的 AI 伺服器）
 * 2. downloadAndInstall：從 GitHub Releases 下載 APK 並呼叫系統安裝程式
 * 3. getAppInfo / canInstall / openInstallSettings
 */
@CapacitorPlugin(name = "NativeBridge")
public class NativeBridgePlugin extends Plugin {

    // 由通知點擊帶入、等待前端讀取的頁面路徑
    static volatile String pendingRoute = null;
    // 進行中的 AI 連線，供「中止」斷開
    private static final ConcurrentHashMap<String, HttpURLConnection> active = new ConcurrentHashMap<>();

    @PluginMethod
    public void cancelRequest(PluginCall call) {
        String id = call.getString("id");
        HttpURLConnection c = id == null ? null : active.remove(id);
        if (c != null) new Thread(c::disconnect).start();
        call.resolve();
    }

    /* ===== 背景保持：前景服務 + 喚醒鎖 + Wi-Fi 鎖 ===== */
    @PluginMethod
    public void startKeepAlive(PluginCall call) {
        Context ctx = getContext();
        Intent i = new Intent(ctx, AiForegroundService.class);
        i.putExtra("text", call.getString("text", "AI 分析中…"));
        try {
            ContextCompat.startForegroundService(ctx, i);
            call.resolve();
        } catch (Exception e) { call.reject(e.getMessage()); }
    }

    @PluginMethod
    public void stopKeepAlive(PluginCall call) {
        Context ctx = getContext();
        ctx.stopService(new Intent(ctx, AiForegroundService.class));
        call.resolve();
    }

    // 完成通知（App 不在前景時使用），點擊後開啟對應頁面
    @PluginMethod
    public void notifyDone(PluginCall call) {
        Context ctx = getContext();
        AiForegroundService.ensureChannels(ctx);
        String route = call.getString("route");
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, AiForegroundService.CH_DONE)
                .setSmallIcon(android.R.drawable.stat_notify_chat)
                .setContentTitle(call.getString("title", "AI 分析完成"))
                .setContentText(call.getString("text", "點此查看結果"))
                .setAutoCancel(true)
                .setContentIntent(AiForegroundService.openApp(ctx, route));
        try {
            ctx.getSystemService(NotificationManager.class).notify(route == null ? AiForegroundService.ID_DONE : route.hashCode(), b.build());
        } catch (SecurityException e) { /* 未允許通知 */ }
        call.resolve();
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(getActivity(), new String[]{Manifest.permission.POST_NOTIFICATIONS}, 7103);
        }
        call.resolve();
    }

    // 分析中螢幕不自動休眠
    @PluginMethod
    public void keepScreenOn(PluginCall call) {
        final boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
        call.resolve();
    }

    @PluginMethod
    public void consumeRoute(PluginCall call) {
        JSObject r = new JSObject();
        r.put("route", pendingRoute);
        pendingRoute = null;
        call.resolve(r);
    }

    private static SSLSocketFactory trustAllFactory() throws Exception {
        TrustManager[] tm = new TrustManager[]{ new X509TrustManager() {
            public void checkClientTrusted(X509Certificate[] c, String a) {}
            public void checkServerTrusted(X509Certificate[] c, String a) {}
            public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
        }};
        SSLContext ctx = SSLContext.getInstance("TLS");
        ctx.init(null, tm, new SecureRandom());
        return ctx.getSocketFactory();
    }

    private static String readAll(InputStream is) throws Exception {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = is.read(buf)) > 0) bo.write(buf, 0, n);
        return bo.toString("UTF-8");
    }

    @PluginMethod
    public void request(PluginCall call) {
        final String url = call.getString("url");
        final String method = call.getString("method", "GET");
        final JSObject headers = call.getObject("headers", new JSObject());
        final String body = call.getString("body");
        final boolean insecure = Boolean.TRUE.equals(call.getBoolean("insecure", false));
        final int timeout = call.getInt("timeout", 20000);
        final String reqId = call.getString("id");
        new Thread(() -> {
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(url).openConnection();
                if (reqId != null) active.put(reqId, c);
                if (insecure && c instanceof HttpsURLConnection) {
                    HttpsURLConnection h = (HttpsURLConnection) c;
                    h.setSSLSocketFactory(trustAllFactory());
                    h.setHostnameVerifier((host, session) -> true);
                }
                c.setRequestMethod(method);
                c.setConnectTimeout(Math.min(timeout, 15000));
                c.setReadTimeout(timeout);
                Iterator<String> keys = headers.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    c.setRequestProperty(k, headers.getString(k));
                }
                if (body != null) {
                    byte[] b = body.getBytes(StandardCharsets.UTF_8);
                    c.setDoOutput(true);
                    c.setFixedLengthStreamingMode(b.length);
                    try (OutputStream os = c.getOutputStream()) { os.write(b); }
                }
                int code = c.getResponseCode();
                InputStream is = code >= 400 ? c.getErrorStream() : c.getInputStream();
                JSObject r = new JSObject();
                r.put("status", code);
                r.put("data", is == null ? "" : readAll(is));
                call.resolve(r);
            } catch (Exception e) {
                call.reject(e.getClass().getSimpleName() + ": " + e.getMessage());
            } finally {
                if (reqId != null) active.remove(reqId);
                if (c != null) c.disconnect();
            }
        }).start();
    }

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        try {
            Context ctx = getContext();
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            JSObject r = new JSObject();
            r.put("versionName", pi.versionName);
            r.put("versionCode", Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode);
            call.resolve(r);
        } catch (Exception e) { call.reject(e.getMessage()); }
    }

    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject r = new JSObject();
        r.put("allowed", Build.VERSION.SDK_INT < 26 || getContext().getPackageManager().canRequestPackageInstalls());
        call.resolve(r);
    }

    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        final String url = call.getString("url");
        new Thread(() -> {
            try {
                Context ctx = getContext();
                File out = new File(ctx.getCacheDir(), "update.apk");
                HttpURLConnection c = null;
                String cur = url;
                // GitHub 下載會轉址到 objects.githubusercontent.com，手動處理轉址
                for (int i = 0; i < 6; i++) {
                    c = (HttpURLConnection) new URL(cur).openConnection();
                    c.setInstanceFollowRedirects(false);
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(60000);
                    c.setRequestProperty("User-Agent", "tw-stock-ai");
                    int code = c.getResponseCode();
                    if (code >= 300 && code < 400) { cur = c.getHeaderField("Location"); c.disconnect(); continue; }
                    if (code != 200) throw new Exception("HTTP " + code);
                    break;
                }
                long total = c.getContentLengthLong();
                long done = 0;
                int lastPct = -1;
                try (InputStream is = c.getInputStream(); FileOutputStream fo = new FileOutputStream(out)) {
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = is.read(buf)) > 0) {
                        fo.write(buf, 0, n);
                        done += n;
                        int pct = total > 0 ? (int) (done * 100 / total) : -1;
                        if (pct != lastPct) {
                            lastPct = pct;
                            JSObject p = new JSObject();
                            p.put("percent", pct);
                            p.put("bytes", done);
                            notifyListeners("downloadProgress", p);
                        }
                    }
                }
                c.disconnect();
                Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", out);
                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(uri, "application/vnd.android.package-archive");
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
                call.resolve();
            } catch (Exception e) {
                call.reject(e.getClass().getSimpleName() + ": " + e.getMessage());
            }
        }).start();
    }
}
