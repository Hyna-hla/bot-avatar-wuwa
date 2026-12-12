import fs from 'node:fs';
import path from 'node:path';

export function writeFrameworkSources(fwDir) {
  const resValues = path.join(fwDir, 'res', 'values');
  const stubsDir = path.join(fwDir, 'stubs');
  fs.mkdirSync(resValues, { recursive: true });
  fs.mkdirSync(stubsDir, { recursive: true });

  // 1. Minimal AOSP package="android" framework-res with exact frozen AOSP 0x0101xxxx public resource IDs
  fs.writeFileSync(
    path.join(fwDir, 'AndroidManifest.xml'),
    `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="android"
    coreApp="true">
</manifest>
`,
  );

  fs.writeFileSync(
    path.join(resValues, 'attrs.xml'),
    `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <attr name="theme" format="reference" />
    <attr name="label" format="reference|string" />
    <attr name="icon" format="reference" />
    <attr name="name" format="string" />
    <attr name="enabled" format="boolean" />
    <attr name="exported" format="boolean" />
    <attr name="launchMode">
        <enum name="standard" value="0" />
        <enum name="singleTop" value="1" />
        <enum name="singleTask" value="2" />
        <enum name="singleInstance" value="3" />
    </attr>
    <attr name="configChanges">
        <flag name="keyboard" value="0x0010" />
        <flag name="keyboardHidden" value="0x0020" />
        <flag name="orientation" value="0x0080" />
        <flag name="screenLayout" value="0x0100" />
        <flag name="uiMode" value="0x0200" />
        <flag name="screenSize" value="0x0400" />
        <flag name="smallestScreenSize" value="0x0800" />
    </attr>
    <attr name="value" format="string|integer|float|boolean|reference" />
    <attr name="minSdkVersion" format="integer|string" />
    <attr name="versionCode" format="integer" />
    <attr name="versionName" format="string" />
    <attr name="targetSdkVersion" format="integer|string" />
    <attr name="allowBackup" format="boolean" />
    <attr name="hardwareAccelerated" format="boolean" />
    <attr name="supportsRtl" format="boolean" />
    <attr name="foregroundServiceType">
        <flag name="dataSync" value="0x00000001" />
        <flag name="mediaPlayback" value="0x00000002" />
        <flag name="specialUse" value="0x40000000" />
    </attr>

    <style name="Theme" />
    <style name="Theme.NoTitleBar" parent="@style/Theme" />

    <public type="attr" name="theme" id="0x01010000" />
    <public type="attr" name="label" id="0x01010001" />
    <public type="attr" name="icon" id="0x01010002" />
    <public type="attr" name="name" id="0x01010003" />
    <public type="attr" name="enabled" id="0x0101000e" />
    <public type="attr" name="exported" id="0x01010010" />
    <public type="attr" name="launchMode" id="0x0101001d" />
    <public type="attr" name="configChanges" id="0x0101001f" />
    <public type="attr" name="value" id="0x01010024" />
    <public type="attr" name="minSdkVersion" id="0x0101020c" />
    <public type="attr" name="versionCode" id="0x0101021b" />
    <public type="attr" name="versionName" id="0x0101021c" />
    <public type="attr" name="targetSdkVersion" id="0x01010270" />
    <public type="attr" name="allowBackup" id="0x01010280" />
    <public type="attr" name="hardwareAccelerated" id="0x010102d3" />
    <public type="attr" name="supportsRtl" id="0x010103af" />
    <public type="attr" name="foregroundServiceType" id="0x01010599" />
    <public type="style" name="Theme" id="0x01030005" />
    <public type="style" name="Theme.NoTitleBar" id="0x01030006" />
</resources>
`,
  );

  // 2. Exact Android SDK compile-time Java stubs matching real ART bootclasspath hierarchy & constant values
  const stubFiles = {
    'android/os/Build.java': `package android.os;
public class Build {
    public static class VERSION { public static int SDK_INT; }
    public static class VERSION_CODES { public static final int O = 26; }
}`,
    'android/os/Bundle.java': `package android.os;
public final class Bundle {}`,
    'android/os/IBinder.java': `package android.os;
public interface IBinder {}`,
    'android/os/Looper.java': `package android.os;
public final class Looper {
    public static Looper getMainLooper() { return null; }
}`,
    'android/os/Handler.java': `package android.os;
public class Handler {
    public Handler(Looper looper) {}
    public final boolean post(Runnable r) { return false; }
    public final boolean postDelayed(Runnable r, long delayMillis) { return false; }
    public final void removeCallbacks(Runnable r) {}
    public final void removeCallbacksAndMessages(Object token) {}
}`,
    'android/net/Uri.java': `package android.net;
public abstract class Uri {
    public static Uri parse(String uriString) { return null; }
    public String getLastPathSegment() { return null; }
}`,
    'android/util/DisplayMetrics.java': `package android.util;
public class DisplayMetrics {
    public float density;
    public int widthPixels;
    public int heightPixels;
}`,
    'android/graphics/Color.java': `package android.graphics;
public class Color {
    public static final int TRANSPARENT = 0;
    public static int parseColor(String colorString) { return 0; }
}`,
    'android/graphics/Paint.java': `package android.graphics;
public class Paint {}`,
    'android/graphics/PixelFormat.java': `package android.graphics;
public class PixelFormat {
    public static final int TRANSLUCENT = -3;
}`,
    'android/content/ComponentName.java': `package android.content;
public final class ComponentName {}`,
    'android/content/res/AssetManager.java': `package android.content.res;
import java.io.IOException;
import java.io.InputStream;
public final class AssetManager {
    public InputStream open(String fileName) throws IOException { return null; }
}`,
    'android/content/res/Resources.java': `package android.content.res;
import android.util.DisplayMetrics;
public class Resources {
    public DisplayMetrics getDisplayMetrics() { return null; }
}`,
    'android/content/ContentResolver.java': `package android.content;
import android.net.Uri;
import java.io.FileNotFoundException;
import java.io.InputStream;
public abstract class ContentResolver {
    public final InputStream openInputStream(Uri uri) throws FileNotFoundException { return null; }
}`,
    'android/content/Intent.java': `package android.content;
import android.net.Uri;
public class Intent {
    public static final String ACTION_OPEN_DOCUMENT = "android.intent.action.OPEN_DOCUMENT";
    public static final String ACTION_SCREEN_OFF = "android.intent.action.SCREEN_OFF";
    public static final String ACTION_SCREEN_ON = "android.intent.action.SCREEN_ON";
    public static final String CATEGORY_OPENABLE = "android.intent.category.OPENABLE";
    public static final int FLAG_ACTIVITY_NEW_TASK = 0x10000000;
    public Intent() {}
    public Intent(String action) {}
    public Intent(Context packageContext, Class<?> cls) {}
    public Intent(String action, Uri uri) {}
    public Intent setAction(String action) { return this; }
    public String getAction() { return null; }
    public Intent setType(String type) { return this; }
    public Intent addCategory(String category) { return this; }
    public Intent addFlags(int flags) { return this; }
    public Uri getData() { return null; }
    public Intent putExtra(String name, String value) { return this; }
    public Intent putExtra(String name, int value) { return this; }
    public boolean hasExtra(String name) { return false; }
    public String getStringExtra(String name) { return null; }
    public int getIntExtra(String name, int defaultValue) { return defaultValue; }
}`,
    'android/content/Context.java': `package android.content;
import android.content.res.AssetManager;
import android.content.res.Resources;
import java.io.File;
public abstract class Context {
    public static final String WINDOW_SERVICE = "window";
    public static final String NOTIFICATION_SERVICE = "notification";
    public static final String SENSOR_SERVICE = "sensor";
    public Object getSystemService(String name) { return null; }
    public AssetManager getAssets() { return null; }
    public Resources getResources() { return null; }
    public ContentResolver getContentResolver() { return null; }
    public File getFilesDir() { return null; }
    public String getPackageName() { return null; }
    public void startActivity(Intent intent) {}
    public ComponentName startService(Intent service) { return null; }
    public ComponentName startForegroundService(Intent service) { return null; }
    public boolean stopService(Intent name) { return false; }
    public Intent registerReceiver(BroadcastReceiver receiver, IntentFilter filter) { return null; }
    public void unregisterReceiver(BroadcastReceiver receiver) {}
}`,
    'android/content/BroadcastReceiver.java': `package android.content;
public abstract class BroadcastReceiver {
    public abstract void onReceive(Context context, Intent intent);
}`,
    'android/content/IntentFilter.java': `package android.content;
public class IntentFilter {
    public IntentFilter() {}
    public IntentFilter(String action) {}
    public void addAction(String action) {}
}`,
    'android/content/ContextWrapper.java': `package android.content;
public class ContextWrapper extends Context {}`,
    'android/content/pm/ServiceInfo.java': `package android.content.pm;
public class ServiceInfo {
    public static final int FOREGROUND_SERVICE_TYPE_SPECIAL_USE = 0x40000000;
}`,
    'android/provider/Settings.java': `package android.provider;
import android.content.Context;
public final class Settings {
    public static final String ACTION_MANAGE_OVERLAY_PERMISSION = "android.settings.action.MANAGE_OVERLAY_PERMISSION";
    public static boolean canDrawOverlays(Context context) { return false; }
}`,
    'android/hardware/Sensor.java': `package android.hardware;
public final class Sensor {
    public static final int TYPE_ACCELEROMETER = 1;
    public int getType() { return 0; }
}`,
    'android/hardware/SensorEvent.java': `package android.hardware;
public class SensorEvent {
    public float[] values;
    public Sensor sensor;
}`,
    'android/hardware/SensorEventListener.java': `package android.hardware;
public interface SensorEventListener {
    void onSensorChanged(SensorEvent event);
    void onAccuracyChanged(Sensor sensor, int accuracy);
}`,
    'android/hardware/SensorManager.java': `package android.hardware;
public abstract class SensorManager {
    public static final int SENSOR_DELAY_GAME = 1;
    public static final int SENSOR_DELAY_UI = 2;
    public Sensor getDefaultSensor(int type) { return null; }
    public boolean registerListener(SensorEventListener listener, Sensor sensor, int samplingPeriodUs) { return false; }
    public void unregisterListener(SensorEventListener listener) {}
}`,
    'android/view/ContextThemeWrapper.java': `package android.view;
import android.content.ContextWrapper;
public class ContextThemeWrapper extends ContextWrapper {}`,
    'android/view/Gravity.java': `package android.view;
public class Gravity {
    public static final int TOP = 0x00000030;
    public static final int START = 0x00800003;
}`,
    'android/view/MotionEvent.java': `package android.view;
public final class MotionEvent {
    public static final int ACTION_DOWN = 0;
    public static final int ACTION_UP = 1;
    public static final int ACTION_MOVE = 2;
    public int getActionMasked() { return 0; }
    public float getRawX() { return 0f; }
    public float getRawY() { return 0f; }
}`,
    'android/view/View.java': `package android.view;
import android.content.Context;
import android.graphics.Paint;
public class View {
    public static final int LAYER_TYPE_HARDWARE = 2;
    public View(Context context) {}
    public void setBackgroundColor(int color) {}
    public void setLayerType(int layerType, Paint paint) {}
    public void setVerticalScrollBarEnabled(boolean verticalScrollBarEnabled) {}
    public void setHorizontalScrollBarEnabled(boolean horizontalScrollBarEnabled) {}
    public boolean post(Runnable action) { return false; }
    public void setOnTouchListener(OnTouchListener l) {}
    public interface OnTouchListener {
        boolean onTouch(View v, MotionEvent event);
    }
}`,
    'android/view/ViewGroup.java': `package android.view;
import android.content.Context;
public abstract class ViewGroup extends View {
    public ViewGroup(Context context) { super(context); }
    public void addView(View child, LayoutParams params) {}
    public static class LayoutParams {
        public static final int MATCH_PARENT = -1;
        public int width;
        public int height;
        public LayoutParams() {}
        public LayoutParams(int width, int height) {}
    }
}`,
    'android/view/ViewConfiguration.java': `package android.view;
import android.content.Context;
public class ViewConfiguration {
    public static ViewConfiguration get(Context context) { return null; }
    public int getScaledTouchSlop() { return 16; }
}`,
    'android/view/ViewManager.java': `package android.view;
public interface ViewManager {
    void addView(View view, ViewGroup.LayoutParams params);
    void updateViewLayout(View view, ViewGroup.LayoutParams params);
    void removeView(View view);
}`,
    'android/view/WindowManager.java': `package android.view;
public interface WindowManager extends ViewManager {
    public static class LayoutParams extends ViewGroup.LayoutParams {
        public static final int TYPE_APPLICATION_OVERLAY = 2038;
        public static final int FLAG_NOT_FOCUSABLE = 0x00000008;
        public static final int FLAG_LAYOUT_NO_LIMITS = 0x00000200;
        public static final int FLAG_HARDWARE_ACCELERATED = 0x01000000;
        public int x;
        public int y;
        public int gravity;
        public LayoutParams(int w, int h, int _type, int _flags, int _format) {}
    }
}`,
    'android/view/Window.java': `package android.view;
public abstract class Window {
    public static final int FEATURE_NO_TITLE = 1;
    public abstract void setStatusBarColor(int color);
    public abstract void setNavigationBarColor(int color);
}`,
    'android/widget/FrameLayout.java': `package android.widget;
import android.content.Context;
import android.view.ViewGroup;
public class FrameLayout extends ViewGroup {
    public FrameLayout(Context context) { super(context); }
    public static class LayoutParams extends ViewGroup.LayoutParams {
        public LayoutParams(int width, int height) { super(width, height); }
    }
}`,
    'android/widget/AbsoluteLayout.java': `package android.widget;
import android.content.Context;
import android.view.ViewGroup;
public class AbsoluteLayout extends ViewGroup {
    public AbsoluteLayout(Context context) { super(context); }
}`,
    'android/webkit/JavascriptInterface.java': `package android.webkit;
import java.lang.annotation.*;
@Retention(RetentionPolicy.RUNTIME)
@Target({ElementType.METHOD})
public @interface JavascriptInterface {}`,
    'android/webkit/ValueCallback.java': `package android.webkit;
public interface ValueCallback<T> {
    void onReceiveValue(T value);
}`,
    'android/webkit/WebSettings.java': `package android.webkit;
public abstract class WebSettings {
    public abstract void setJavaScriptEnabled(boolean flag);
    public abstract void setDomStorageEnabled(boolean flag);
    public abstract void setAllowFileAccess(boolean allow);
    public abstract void setAllowContentAccess(boolean allow);
    public abstract void setAllowFileAccessFromFileURLs(boolean flag);
    public abstract void setAllowUniversalAccessFromFileURLs(boolean flag);
    public abstract void setMediaPlaybackRequiresUserGesture(boolean require);
}`,
    'android/webkit/WebViewClient.java': `package android.webkit;
public class WebViewClient {
    public void onPageFinished(WebView view, String url) {}
}`,
    'android/webkit/WebChromeClient.java': `package android.webkit;
public class WebChromeClient {}`,
    'android/webkit/WebView.java': `package android.webkit;
import android.content.Context;
import android.widget.AbsoluteLayout;
public class WebView extends AbsoluteLayout {
    public WebView(Context context) { super(context); }
    public WebSettings getSettings() { return null; }
    public void setWebViewClient(WebViewClient client) {}
    public void setWebChromeClient(WebChromeClient client) {}
    public void addJavascriptInterface(Object object, String name) {}
    public void loadUrl(String url) {}
    public void evaluateJavascript(String script, ValueCallback<String> resultCallback) {}
    public void onResume() {}
    public void onPause() {}
    public void destroy() {}
}`,
    'android/app/PendingIntent.java': `package android.app;
import android.content.Context;
import android.content.Intent;
public final class PendingIntent {
    public static final int FLAG_IMMUTABLE = 0x04000000;
    public static final int FLAG_UPDATE_CURRENT = 0x08000000;
    public static PendingIntent getActivity(Context context, int requestCode, Intent intent, int flags) { return null; }
    public static PendingIntent getService(Context context, int requestCode, Intent intent, int flags) { return null; }
}`,
    'android/app/NotificationChannel.java': `package android.app;
public final class NotificationChannel {
    public NotificationChannel(String id, CharSequence name, int importance) {}
    public void setDescription(String description) {}
    public void setShowBadge(boolean showBadge) {}
}`,
    'android/app/NotificationManager.java': `package android.app;
public class NotificationManager {
    public static final int IMPORTANCE_LOW = 2;
    public void createNotificationChannel(NotificationChannel channel) {}
}`,
    'android/app/Notification.java': `package android.app;
import android.content.Context;
public class Notification {
    public static class Action {
        public static final class Builder {
            public Builder(int icon, CharSequence title, PendingIntent intent) {}
            public Action build() { return null; }
        }
    }
    public static class Builder {
        public Builder(Context context) {}
        public Builder(Context context, String channelId) {}
        public Builder setSmallIcon(int icon) { return this; }
        public Builder setContentTitle(CharSequence title) { return this; }
        public Builder setContentText(CharSequence text) { return this; }
        public Builder setContentIntent(PendingIntent intent) { return this; }
        public Builder setOngoing(boolean ongoing) { return this; }
        public Builder addAction(Action action) { return this; }
        public Notification build() { return null; }
    }
}`,
    'android/app/Activity.java': `package android.app;
import android.content.Intent;
import android.os.Bundle;
import android.view.ContextThemeWrapper;
import android.view.View;
import android.view.Window;
public class Activity extends ContextThemeWrapper {
    public static final int RESULT_OK = -1;
    protected void onCreate(Bundle savedInstanceState) {}
    protected void onResume() {}
    protected void onPause() {}
    protected void onDestroy() {}
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {}
    public void startActivityForResult(Intent intent, int requestCode) {}
    public final boolean requestWindowFeature(int featureId) { return false; }
    public Window getWindow() { return null; }
    public void setContentView(View view) {}
    public final void runOnUiThread(Runnable action) {}
    public boolean moveTaskToBack(boolean nonRoot) { return false; }
}`,
    'android/app/Service.java': `package android.app;
import android.content.ContextWrapper;
import android.content.Intent;
import android.os.IBinder;
public abstract class Service extends ContextWrapper {
    public static final int START_STICKY = 1;
    public static final int START_NOT_STICKY = 2;
    public void onCreate() {}
    public int onStartCommand(Intent intent, int flags, int startId) { return START_STICKY; }
    public void onDestroy() {}
    public abstract IBinder onBind(Intent intent);
    public final void startForeground(int id, Notification notification) {}
    public final void startForeground(int id, Notification notification, int foregroundServiceType) {}
    public final void stopSelf() {}
}`,
  };

  for (const [rel, code] of Object.entries(stubFiles)) {
    const out = path.join(stubsDir, rel);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, code);
  }
}
