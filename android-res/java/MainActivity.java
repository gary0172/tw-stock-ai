package com.gary0172.twstockai;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativeBridgePlugin.class); // 需在 super.onCreate 之前註冊
        super.onCreate(savedInstanceState);
    }
}
