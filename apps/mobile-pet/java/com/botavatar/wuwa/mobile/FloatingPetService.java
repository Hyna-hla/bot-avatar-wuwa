package com.botavatar.wuwa.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

public class FloatingPetService extends Service {
    public static final String ACTION_START_OR_UPDATE = "com.botavatar.wuwa.mobile.START_OR_UPDATE";
    public static final String ACTION_NEXT_CHAR = "com.botavatar.wuwa.mobile.NEXT_CHAR";
    public static final String ACTION_STOP = "com.botavatar.wuwa.mobile.STOP";

    private static final String CHANNEL_ID = "wuwa_floating_pet";
    private static final int NOTIF_ID = 2501;
    private static volatile boolean running = false;

    private WindowManager windowManager;
    private WindowManager.LayoutParams layoutParams;
    private FrameLayout container;
    private WebView webView;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private String currentCharacter = "aemeath";
    private int currentSizeDp = 150;
    private float density = 2.75f;
    private int touchSlop = 16;

    // Phase 6：贴边磁吸探头（-1 左贴边, 0 自由悬浮, 1 右贴边）
    private int dockedSide = 0;
    // Phase 6：低功耗摇一摇监听 + 息屏自动休眠（锁屏后 0% 传感器与 WebGL 耗电）
    private SensorManager sensorManager;
    private Sensor accelSensor;
    private ShakeListener shakeListener;
    private BroadcastReceiver screenReceiver;
    private boolean screenOn = true;

    public static boolean isRunning() {
        return running;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        running = true;
        DisplayMetrics dm = getResources().getDisplayMetrics();
        density = dm.density;
        touchSlop = ViewConfiguration.get(this).getScaledTouchSlop();
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        startForegroundCompat();
        setupShakeAndScreenLifecycle();
    }

    // Phase 6：注册低功耗加速度计摇一摇 + 息屏/亮屏广播，锁屏后彻底停传感与 WebGL。
    private void setupShakeAndScreenLifecycle() {
        sensorManager = (SensorManager) getSystemService(SENSOR_SERVICE);
        if (sensorManager != null) {
            accelSensor = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
            shakeListener = new ShakeListener();
        }
        screenReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (intent == null) return;
                String action = intent.getAction();
                if (Intent.ACTION_SCREEN_OFF.equals(action)) {
                    screenOn = false;
                    if (sensorManager != null && shakeListener != null) {
                        sensorManager.unregisterListener(shakeListener);
                    }
                    if (webView != null) webView.onPause();
                } else if (Intent.ACTION_SCREEN_ON.equals(action)) {
                    screenOn = true;
                    if (webView != null) webView.onResume();
                    registerShakeIfScreenOn();
                }
            }
        };
        IntentFilter filter = new IntentFilter();
        filter.addAction(Intent.ACTION_SCREEN_OFF);
        filter.addAction(Intent.ACTION_SCREEN_ON);
        registerReceiver(screenReceiver, filter);
        registerShakeIfScreenOn();
    }

    private void registerShakeIfScreenOn() {
        if (screenOn && sensorManager != null && accelSensor != null && shakeListener != null) {
            sensorManager.registerListener(shakeListener, accelSensor, SensorManager.SENSOR_DELAY_UI);
        }
    }

    // 合成线性加速度 > 15.5f 在 900ms 内连续触发 3 次，且距上次触发 > 2500ms → 眩晕联动。
    private final class ShakeListener implements SensorEventListener {
        private final float[] gravity = new float[3];
        private boolean primed = false;
        private int burstCount = 0;
        private long burstStartMs = 0L;
        private long lastFireMs = 0L;

        @Override
        public void onSensorChanged(SensorEvent event) {
            if (event.sensor.getType() != Sensor.TYPE_ACCELEROMETER) return;
            final float alpha = 0.8f;
            for (int i = 0; i < 3; i++) {
                gravity[i] = alpha * gravity[i] + (1 - alpha) * event.values[i];
            }
            float lx = event.values[0] - gravity[0];
            float ly = event.values[1] - gravity[1];
            float lz = event.values[2] - gravity[2];
            float linear = (float) Math.sqrt(lx * lx + ly * ly + lz * lz);
            if (!primed) { primed = true; return; }
            long now = System.currentTimeMillis();
            if (linear <= 15.5f) return;
            if (burstCount == 0 || now - burstStartMs > 900L) {
                burstCount = 1;
                burstStartMs = now;
            } else {
                burstCount++;
            }
            if (burstCount >= 3 && now - lastFireMs > 2500L) {
                lastFireMs = now;
                burstCount = 0;
                mainHandler.post(() -> {
                    if (webView != null) {
                        webView.evaluateJavascript("window.__shakeDizzy && window.__shakeDizzy();", null);
                    }
                });
            }
        }

        @Override
        public void onAccuracyChanged(Sensor sensor, int accuracy) {}
    }

    private void startForegroundCompat() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm != null) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "鸣潮桌面悬浮桌宠",
                NotificationManager.IMPORTANCE_LOW
            );
            ch.setDescription("保持 2.5D 鸣潮桌宠悬浮于手机屏幕上方");
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }

        Intent openApp = new Intent(this, MainActivity.class);
        PendingIntent piOpen = PendingIntent.getActivity(
            this, 1, openApp, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent nextChar = new Intent(this, FloatingPetService.class).setAction(ACTION_NEXT_CHAR);
        PendingIntent piNext = PendingIntent.getService(
            this, 2, nextChar, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent stopSvc = new Intent(this, FloatingPetService.class).setAction(ACTION_STOP);
        PendingIntent piStop = PendingIntent.getService(
            this, 3, stopSvc, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification.Builder nb = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);

        Notification notif = nb
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("鸣潮 2.5D 桌宠运行中")
            .setContentText("单点互动 · 双击换角色 · 按住可拖动")
            .setContentIntent(piOpen)
            .setOngoing(true)
            .addAction(new Notification.Action.Builder(0, "切换角色", piNext).build())
            .addAction(new Notification.Action.Builder(0, "关闭悬浮", piStop).build())
            .build();

        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIF_ID, notif);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null) {
            String act = intent.getAction();
            if (ACTION_STOP.equals(act)) {
                stopSelf();
                return START_NOT_STICKY;
            }
            if (ACTION_NEXT_CHAR.equals(act)) {
                if (webView != null) {
                    webView.evaluateJavascript("window.__nextCharacter && window.__nextCharacter()", null);
                }
                return START_STICKY;
            }
            if (intent.hasExtra("character")) {
                currentCharacter = MainActivity.sanitizeAnyId(this, intent.getStringExtra("character"));
            }
            if (intent.hasExtra("sizeDp")) {
                currentSizeDp = Math.max(100, Math.min(260, intent.getIntExtra("sizeDp", 150)));
            }
        }

        if (!Settings.canDrawOverlays(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }

        ensureOverlayMounted();
        return START_STICKY;
    }

    private int dpToPx(float dp) {
        return Math.round(dp * density);
    }

    private void ensureOverlayMounted() {
        int spanPx = dpToPx(currentSizeDp * 1.72f);
        if (container != null && webView != null) {
            layoutParams.width = spanPx;
            layoutParams.height = spanPx;
            windowManager.updateViewLayout(container, layoutParams);
            final String js = "window.__applyOverlayConfig && window.__applyOverlayConfig('"
                + currentCharacter + "'," + currentSizeDp + ")";
            webView.evaluateJavascript(js, null);
            return;
        }

        DisplayMetrics dm = getResources().getDisplayMetrics();
        layoutParams = new WindowManager.LayoutParams(
            spanPx,
            spanPx,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
                | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.TRANSLUCENT
        );
        layoutParams.gravity = Gravity.TOP | Gravity.START;
        layoutParams.x = Math.max(16, dm.widthPixels - spanPx - dpToPx(12));
        layoutParams.y = Math.max(80, dm.heightPixels - spanPx - dpToPx(120));

        container = new FrameLayout(this);
        container.setBackgroundColor(Color.TRANSPARENT);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.TRANSPARENT);
        webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);

        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(true);
        ws.setAllowFileAccessFromFileURLs(true);
        ws.setAllowUniversalAccessFromFileURLs(true);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                final String js = "window.__applyOverlayConfig && window.__applyOverlayConfig('"
                    + currentCharacter + "'," + currentSizeDp + ")";
                view.evaluateJavascript(js, null);
            }
        });
        webView.addJavascriptInterface(new OverlayBridge(), "AndroidOverlay");

        installTouchController(webView);

        container.addView(webView, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ));

        windowManager.addView(container, layoutParams);
        webView.loadUrl("file:///android_asset/overlay.html");
    }

    private void installTouchController(View target) {
        target.setOnTouchListener(new View.OnTouchListener() {
            private int startWinX, startWinY;
            private float downRawX, downRawY;
            private boolean dragging = false;
            private long lastTapUpMs = 0L;
            private long lastLookEvalMs = 0L;
            private Runnable pendingSingleTap = null;

            @Override
            public boolean onTouch(View v, MotionEvent ev) {
                if (container == null || layoutParams == null) return false;
                switch (ev.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        startWinX = layoutParams.x;
                        startWinY = layoutParams.y;
                        downRawX = ev.getRawX();
                        downRawY = ev.getRawY();
                        dragging = false;
                        return true;

                    case MotionEvent.ACTION_MOVE: {
                        float dx = ev.getRawX() - downRawX;
                        float dy = ev.getRawY() - downRawY;
                        if (!dragging && Math.hypot(dx, dy) > touchSlop) {
                            dragging = true;
                        }
                        if (dragging) {
                            layoutParams.x = Math.round(startWinX + dx);
                            layoutParams.y = Math.round(startWinY + dy);
                            windowManager.updateViewLayout(container, layoutParams);

                            long now = System.currentTimeMillis();
                            if (webView != null && now - lastLookEvalMs >= 28L) {
                                lastLookEvalMs = now;
                                float gx = Math.max(-1.5f, Math.min(1.5f, dx / dpToPx(90)));
                                float gy = Math.max(-1.5f, Math.min(1.5f, dy / dpToPx(90)));
                                webView.evaluateJavascript(
                                    "window.__onDragGaze && window.__onDragGaze(" + gx + "," + gy + ")",
                                    null
                                );
                            }
                        }
                        return true;
                    }

                    case MotionEvent.ACTION_UP: {
                        if (dragging) {
                            if (webView != null) {
                                webView.evaluateJavascript("window.__onDragEnd && window.__onDragEnd()", null);
                            }
                            dragging = false;
                            // Phase 6：松手边缘磁吸——拖到屏幕左右边缘外侧时半隐藏并歪头探头偷看
                            int screenW = getResources().getDisplayMetrics().widthPixels;
                            int spanPx = dpToPx(currentSizeDp * 1.72f);
                            int snapMarginPx = dpToPx(28);
                            int hideOffsetPx = Math.round(spanPx * 0.42f);
                            if (layoutParams.x < snapMarginPx) {
                                layoutParams.x = -hideOffsetPx;
                                dockedSide = -1;
                                windowManager.updateViewLayout(container, layoutParams);
                                if (webView != null) {
                                    webView.evaluateJavascript("window.__setEdgePeek && window.__setEdgePeek(-1);", null);
                                }
                            } else if (layoutParams.x + spanPx > screenW - snapMarginPx) {
                                layoutParams.x = screenW - spanPx + hideOffsetPx;
                                dockedSide = 1;
                                windowManager.updateViewLayout(container, layoutParams);
                                if (webView != null) {
                                    webView.evaluateJavascript("window.__setEdgePeek && window.__setEdgePeek(1);", null);
                                }
                            } else if (dockedSide != 0) {
                                dockedSide = 0;
                                if (webView != null) {
                                    webView.evaluateJavascript("window.__setEdgePeek && window.__setEdgePeek(0);", null);
                                }
                            }
                            return true;
                        }
                        // Phase 6：扒边半隐藏时，点一下立刻弹回屏幕内并打招呼
                        if (dockedSide != 0) {
                            int screenW = getResources().getDisplayMetrics().widthPixels;
                            int spanPx = dpToPx(currentSizeDp * 1.72f);
                            layoutParams.x = (dockedSide == -1) ? dpToPx(8) : (screenW - spanPx - dpToPx(8));
                            dockedSide = 0;
                            windowManager.updateViewLayout(container, layoutParams);
                            if (webView != null) {
                                webView.evaluateJavascript("window.__setEdgePeek && window.__setEdgePeek(0); window.__tapReact && window.__tapReact();", null);
                            }
                            lastTapUpMs = 0L;
                            return true;
                        }
                        long now = System.currentTimeMillis();
                        if (now - lastTapUpMs < 290L) {
                            if (pendingSingleTap != null) {
                                mainHandler.removeCallbacks(pendingSingleTap);
                                pendingSingleTap = null;
                            }
                            lastTapUpMs = 0L;
                            if (webView != null) {
                                webView.evaluateJavascript("window.__nextCharacter && window.__nextCharacter()", null);
                            }
                        } else {
                            lastTapUpMs = now;
                            pendingSingleTap = () -> {
                                if (webView != null) {
                                    webView.evaluateJavascript("window.__tapReact && window.__tapReact()", null);
                                }
                            };
                            mainHandler.postDelayed(pendingSingleTap, 240L);
                        }
                        return true;
                    }
                }
                return false;
            }
        });
    }

    public final class OverlayBridge {
        @JavascriptInterface
        public String loadPack(String id) {
            return MainActivity.readPackJson(FloatingPetService.this, id);
        }

        @JavascriptInterface
        public String listCustomPacks() {
            return MainActivity.listCustomPacksJson(FloatingPetService.this);
        }

        @JavascriptInterface
        public void closeOverlay() {
            mainHandler.post(FloatingPetService.this::stopSelf);
        }
    }

    @Override
    public void onDestroy() {
        running = false;
        mainHandler.removeCallbacksAndMessages(null);
        if (sensorManager != null && shakeListener != null) {
            sensorManager.unregisterListener(shakeListener);
        }
        if (screenReceiver != null) {
            try {
                unregisterReceiver(screenReceiver);
            } catch (Exception ignored) {}
            screenReceiver = null;
        }
        if (container != null && windowManager != null) {
            try {
                windowManager.removeView(container);
            } catch (Exception ignored) {}
            container = null;
        }
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
