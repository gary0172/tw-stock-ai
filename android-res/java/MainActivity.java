package com.gary0172.twstockai;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativeBridgePlugin.class); // 需在 super.onCreate 之前註冊
        super.onCreate(savedInstanceState);
        takeRoute(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        takeRoute(intent);
    }

    // 從「分析完成」通知帶入要開啟的頁面，前端在 resume 時讀取
    private void takeRoute(Intent i) {
        if (i != null && i.hasExtra("route")) {
            NativeBridgePlugin.pendingRoute = i.getStringExtra("route");
            i.removeExtra("route");
        }
    }
}
