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
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity implements SensorEventListener {
    private static final int REQ_IMPORT_PACK = 4101;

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
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_IMPORT_PACK && resultCode == RESULT_OK && data != null && data.getData() != null) {
            Uri uri = data.getData();
            try (InputStream is = getContentResolver().openInputStream(uri)) {
                if (is == null) return;
                String raw = readUtf8(is);
                String seg = uri.getLastPathSegment();
                String savedId = saveCustomPackToDisk(this, seg != null ? seg : "custom", raw);
                if (savedId != null && webView != null) {
                    final String js = "window.__onCustomPackImported && window.__onCustomPackImported('" + savedId + "')";
                    webView.post(() -> {
                        if (webView != null) webView.evaluateJavascript(js, null);
                    });
                } else if (webView != null) {
                    webView.post(() -> {
                        if (webView != null) webView.evaluateJavascript("window.__onPackImportError && window.__onPackImportError()", null);
                    });
                }
            } catch (Exception e) {
                if (webView != null) {
                    webView.post(() -> {
                        if (webView != null) webView.evaluateJavascript("window.__onPackImportError && window.__onPackImportError()", null);
                    });
                }
            }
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
            return readPackJson(MainActivity.this, id);
        }

        @JavascriptInterface
        public String listCustomPacks() {
            return listCustomPacksJson(MainActivity.this);
        }

        @JavascriptInterface
        public void openPackPicker() {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            startActivityForResult(intent, REQ_IMPORT_PACK);
        }

        @JavascriptInterface
        public String saveCustomPack(String fileName, String rawJson) {
            String id = saveCustomPackToDisk(MainActivity.this, fileName, rawJson);
            return id != null ? id : "";
        }

        @JavascriptInterface
        public boolean deleteCustomPack(String id) {
            if (id == null || !id.startsWith("custom-")) return false;
            String safe = sanitizeCustomId(id);
            File f = new File(customPacksDir(MainActivity.this), safe + ".json");
            return f.exists() && f.delete();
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
            svc.putExtra("character", sanitizeAnyId(MainActivity.this, characterId));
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

    static File customPacksDir(Context ctx) {
        File dir = new File(ctx.getFilesDir(), "custom_packs");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    static String sanitizeCustomId(String raw) {
        String cleaned = raw.replaceAll("\\.json$", "")
            .replaceAll("[^a-zA-Z0-9_\\-\\u4e00-\\u9fa5]", "-");
        if (cleaned.isEmpty()) cleaned = "pack";
        if (cleaned.length() > 36) cleaned = cleaned.substring(0, 36);
        return cleaned.startsWith("custom-") ? cleaned : ("custom-" + cleaned);
    }

    static String saveCustomPackToDisk(Context ctx, String fileName, String rawJson) {
        if (rawJson == null || !rawJson.contains("\"rig\"") || !rawJson.contains("\"face\"")) {
            return null;
        }
        String baseName = fileName != null ? fileName : "pack";
        int slash = Math.max(baseName.lastIndexOf('/'), baseName.lastIndexOf(':'));
        if (slash >= 0 && slash + 1 < baseName.length()) baseName = baseName.substring(slash + 1);
        String id = sanitizeCustomId(baseName);
        File out = new File(customPacksDir(ctx), id + ".json");
        try (FileOutputStream fos = new FileOutputStream(out)) {
            fos.write(rawJson.getBytes(StandardCharsets.UTF_8));
            return id;
        } catch (Exception e) {
            return null;
        }
    }

    static String listCustomPacksJson(Context ctx) {
        File[] files = customPacksDir(ctx).listFiles();
        if (files == null || files.length == 0) return "[]";
        StringBuilder sb = new StringBuilder("[");
        boolean first = true;
        for (File f : files) {
            String fn = f.getName();
            if (!fn.endsWith(".json")) continue;
            String id = fn.substring(0, fn.length() - 5);
            String label = id.replaceFirst("^custom-", "");
            if (!first) sb.append(',');
            first = false;
            sb.append("{\"id\":\"").append(escapeJson(id))
              .append("\",\"name\":\"★ ").append(escapeJson(label)).append("\"}");
        }
        sb.append(']');
        return sb.toString();
    }

    private static String escapeJson(String s) {
        return s.replace("\\", "\\\\").replace("\"", "\\\"");
    }

    static String readUtf8(InputStream is) throws Exception {
        try (ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[16384];
            int r;
            while ((r = is.read(buf)) != -1) bos.write(buf, 0, r);
            return new String(bos.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    static String readPackJson(Context ctx, String id) {
        if (id != null && id.startsWith("custom-")) {
            File f = new File(customPacksDir(ctx), sanitizeCustomId(id) + ".json");
            if (f.exists()) {
                try (InputStream is = new FileInputStream(f)) {
                    return readUtf8(is);
                } catch (Exception ignored) {}
            }
        }
        String safe = sanitizeBuiltinId(id);
        try (InputStream is = ctx.getAssets().open("vendor/avatars/" + safe + ".json")) {
            return readUtf8(is);
        } catch (Exception e) {
            return "";
        }
    }

    static String sanitizeAnyId(Context ctx, String id) {
        if (id != null && id.startsWith("custom-")) {
            String cid = sanitizeCustomId(id);
            if (new File(customPacksDir(ctx), cid + ".json").exists()) return cid;
        }
        return sanitizeBuiltinId(id);
    }

    static String sanitizeBuiltinId(String id) {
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
