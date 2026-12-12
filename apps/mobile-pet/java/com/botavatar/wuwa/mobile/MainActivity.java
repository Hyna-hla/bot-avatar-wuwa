package com.botavatar.wuwa.mobile;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity implements SensorEventListener {
    private WebView webView;
    private SensorManager sensorManager;
    private Sensor accelSensor;
    private boolean gyroEnabled = false;
    private float smoothGx = 0f;
    private float smoothGy = 0f;
    private long lastSensorPushMs = 0L;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        super.onCreate(savedInstanceState);

        Window win = getWindow();
        if (win != null) {
            win.setStatusBarColor(Color.parseColor("#0D111A"));
            win.setNavigationBarColor(Color.parseColor("#0D111A"));
        }

        sensorManager = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
        if (sensorManager != null) {
            accelSensor = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
        }

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#0D111A"));
        webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);

        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(true);
        ws.setAllowContentAccess(true);
        ws.setAllowFileAccessFromFileURLs(true);
        ws.setAllowUniversalAccessFromFileURLs(true);
        ws.setMediaPlaybackRequiresUserGesture(false);

        webView.setWebViewClient(new WebViewClient());
        webView.setWebChromeClient(new WebChromeClient());
        webView.addJavascriptInterface(new Bridge(), "AndroidPet");

        setContentView(webView);
        webView.loadUrl("file:///android_asset/index.html");
    }

    private void updateGyroRegistration() {
        if (sensorManager == null || accelSensor == null) return;
        sensorManager.unregisterListener(this);
        if (gyroEnabled) {
            sensorManager.registerListener(this, accelSensor, SensorManager.SENSOR_DELAY_GAME);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
            webView.evaluateJavascript("window.__onHostResume && window.__onHostResume()", null);
        }
        if (gyroEnabled) updateGyroRegistration();
    }

    @Override
    protected void onPause() {
        if (sensorManager != null) sensorManager.unregisterListener(this);
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (sensorManager != null) sensorManager.unregisterListener(this);
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (!gyroEnabled || webView == null || event.sensor.getType() != Sensor.TYPE_ACCELEROMETER) return;
        long now = System.currentTimeMillis();
        // Low-pass filter accelerometer tilt (x: left/right tilt, y: pitch tilt relative to ~45deg holding angle)
        float rawX = -event.values[0] / 5.5f;
        float rawY = (event.values[1] - 5.2f) / 5.5f;
        rawX = Math.max(-1.2f, Math.min(1.2f, rawX));
        rawY = Math.max(-1.2f, Math.min(1.2f, rawY));
        smoothGx = smoothGx * 0.80f + rawX * 0.20f;
        smoothGy = smoothGy * 0.80f + rawY * 0.20f;
        if (now - lastSensorPushMs >= 32L) {
            lastSensorPushMs = now;
            final String js = "window.__onNativeTilt && window.__onNativeTilt(" + smoothGx + "," + smoothGy + ")";
            webView.post(() -> {
                if (webView != null) webView.evaluateJavascript(js, null);
            });
        }
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {}

    public final class Bridge {
        @JavascriptInterface
        public String loadPack(String id) {
            String safe = sanitizeId(id);
            try (InputStream is = getAssets().open("vendor/avatars/" + safe + ".json");
                 ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
                byte[] buf = new byte[16384];
                int r;
                while ((r = is.read(buf)) != -1) {
                    bos.write(buf, 0, r);
                }
                return new String(bos.toByteArray(), StandardCharsets.UTF_8);
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public boolean canDrawOverlays() {
            return Settings.canDrawOverlays(MainActivity.this);
        }

        @JavascriptInterface
        public void requestOverlayPermission() {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:" + getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        }

        @JavascriptInterface
        public boolean isFloatingRunning() {
            return FloatingPetService.isRunning();
        }

        @JavascriptInterface
        public void startFloatingPet(String characterId, int sizeDp, boolean goHome) {
            if (!Settings.canDrawOverlays(MainActivity.this)) {
                requestOverlayPermission();
                return;
            }
            Intent svc = new Intent(MainActivity.this, FloatingPetService.class);
            svc.setAction(FloatingPetService.ACTION_START_OR_UPDATE);
            svc.putExtra("character", sanitizeId(characterId));
            svc.putExtra("sizeDp", Math.max(100, Math.min(260, sizeDp)));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(svc);
            } else {
                startService(svc);
            }
            if (goHome) {
                runOnUiThread(() -> moveTaskToBack(true));
            }
        }

        @JavascriptInterface
        public void stopFloatingPet() {
            Intent svc = new Intent(MainActivity.this, FloatingPetService.class);
            stopService(svc);
        }

        @JavascriptInterface
        public void setGyro(boolean enabled) {
            gyroEnabled = enabled;
            runOnUiThread(MainActivity.this::updateGyroRegistration);
        }
    }

    static String sanitizeId(String id) {
        if (id == null) return "aemeath";
        switch (id) {
            case "shorekeeper":
            case "aemeath":
            case "qingxiao":
            case "lily":
            case "denia":
            case "rover-female":
            case "rover-male":
                return id;
            default:
                return "aemeath";
        }
    }
}
