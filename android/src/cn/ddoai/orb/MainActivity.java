package cn.ddoai.orb;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;

public class MainActivity extends Activity {
    private static final String PREFS_NAME = "ddo_orb_prefs";
    private static final String KEY_HOST = "mac_host";
    private static final String KEY_CLIENT_HASH = "client_hash";
    private static final String KEY_APK_VER = "apk_ver";

    private WebView webView;
    private SharedPreferences prefs;

    private volatile boolean running = false;
    private volatile boolean pageReady = false;
    private volatile boolean updating = false;
    private volatile boolean pendingOtaNotice = false;
    private volatile String currentHost = "";
    private volatile String localClientHash = "";
    private volatile HttpURLConnection activeConn = null;
    private Thread sseThread = null;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }

        applyImmersiveMode();
        prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        currentHost = resolveHost();

        int savedApkVer = prefs.getInt(KEY_APK_VER, 0);
        if (savedApkVer != BuildConfig.VERSION_CODE) {
            deleteDir(new File(getFilesDir(), "www"));
            deleteDir(new File(getFilesDir(), "www_tmp"));
            localClientHash = BuildConfig.CLIENT_HASH;
            prefs.edit()
                .putInt(KEY_APK_VER, BuildConfig.VERSION_CODE)
                .putString(KEY_CLIENT_HASH, localClientHash)
                .apply();
        } else {
            localClientHash = prefs.getString(KEY_CLIENT_HASH, BuildConfig.CLIENT_HASH);
        }

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#04060A"));
        webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setAllowFileAccess(true);
        settings.setAllowUniversalAccessFromFileURLs(true);
        settings.setAllowFileAccessFromFileURLs(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        }

        webView.addJavascriptInterface(new NativeBridge(), "DdoOrbNative");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
                startSseLoop();
            }
        });

        setContentView(webView);
        webView.loadUrl(getWebEntryUrl());
    }

    private String getWebEntryUrl() {
        File wwwDir = new File(getFilesDir(), "www");
        File idx = new File(wwwDir, "index.html");
        File eng = new File(wwwDir, "engine.js");
        if (idx.isFile() && eng.isFile() && idx.length() > 500 && eng.length() > 8000) {
            return "file://" + idx.getAbsolutePath();
        }
        return "file:///android_asset/www/index.html";
    }

    private void deleteDir(File dir) {
        if (dir == null || !dir.exists()) return;
        File[] children = dir.listFiles();
        if (children != null) {
            for (File c : children) {
                if (c.isDirectory()) deleteDir(c);
                else c.delete();
            }
        }
        dir.delete();
    }

    private byte[] fetchBytes(String urlStr) throws Exception {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setRequestProperty("Cache-Control", "no-cache");
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(8000);
            conn.connect();
            if (conn.getResponseCode() != 200) {
                throw new Exception("HTTP " + conn.getResponseCode());
            }
            InputStream in = conn.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            in.close();
            return out.toByteArray();
        } finally {
            if (conn != null) {
                try { conn.disconnect(); } catch (Exception ignored) {}
            }
        }
    }

    private void writeFileBytes(File file, byte[] data) throws Exception {
        FileOutputStream fos = new FileOutputStream(file);
        try {
            fos.write(data);
            fos.flush();
        } finally {
            fos.close();
        }
    }

    private void triggerOtaSync(final String baseUrl, final String serverHash) {
        if (updating || baseUrl == null || baseUrl.isEmpty()) return;
        updating = true;
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    notifyStatus(true, "正在热更新客户端...");
                    byte[] htmlBytes = fetchBytes(baseUrl + "/index.html");
                    byte[] jsBytes = fetchBytes(baseUrl + "/engine.js");
                    byte[] manifestBytes = null;
                    try { manifestBytes = fetchBytes(baseUrl + "/manifest.json"); } catch (Exception ignored) {}

                    String htmlStr = new String(htmlBytes, "UTF-8");
                    if (!htmlStr.contains("engine.js") || jsBytes.length < 8000) {
                        throw new Exception("Invalid client bundle");
                    }

                    File tmpDir = new File(getFilesDir(), "www_tmp");
                    deleteDir(tmpDir);
                    tmpDir.mkdirs();
                    writeFileBytes(new File(tmpDir, "index.html"), htmlBytes);
                    writeFileBytes(new File(tmpDir, "engine.js"), jsBytes);
                    if (manifestBytes != null && manifestBytes.length > 10) {
                        writeFileBytes(new File(tmpDir, "manifest.json"), manifestBytes);
                    }

                    File wwwDir = new File(getFilesDir(), "www");
                    deleteDir(wwwDir);
                    if (!tmpDir.renameTo(wwwDir)) {
                        wwwDir.mkdirs();
                        writeFileBytes(new File(wwwDir, "index.html"), htmlBytes);
                        writeFileBytes(new File(wwwDir, "engine.js"), jsBytes);
                        if (manifestBytes != null && manifestBytes.length > 10) {
                            writeFileBytes(new File(wwwDir, "manifest.json"), manifestBytes);
                        }
                        deleteDir(tmpDir);
                    }

                    if (serverHash != null && !serverHash.isEmpty()) {
                        localClientHash = serverHash;
                        prefs.edit().putString(KEY_CLIENT_HASH, serverHash).apply();
                    }
                    pendingOtaNotice = true;

                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            if (webView == null) return;
                            pageReady = false;
                            webView.clearCache(true);
                            webView.loadUrl(getWebEntryUrl());
                        }
                    });
                } catch (Exception e) {
                    notifyStatus(true, "热更新跳过: " + e.getMessage());
                } finally {
                    updating = false;
                }
            }
        }, "ddo-orb-ota");
        t.setDaemon(true);
        t.start();
    }

    private synchronized void startSseLoop() {
        stopSseLoop();
        if (currentHost == null || currentHost.trim().isEmpty()) {
            notifyStatus(false, "未设置 Mac 地址");
            return;
        }
        running = true;
        final String targetBase = currentHost.trim();
        sseThread = new Thread(new Runnable() {
            @Override
            public void run() {
                while (running) {
                    HttpURLConnection conn = null;
                    try {
                        notifyStatus(false, "正在连接 " + targetBase + " ...");
                        URL url = new URL(targetBase + "/events");
                        conn = (HttpURLConnection) url.openConnection();
                        activeConn = conn;
                        conn.setRequestMethod("GET");
                        conn.setRequestProperty("Accept", "text/event-stream");
                        conn.setRequestProperty("Cache-Control", "no-cache");
                        conn.setConnectTimeout(5000);
                        conn.setReadTimeout(35000);
                        conn.connect();

                        int code = conn.getResponseCode();
                        if (code != 200) {
                            throw new Exception("HTTP " + code);
                        }

                        notifyStatus(true, "已连接 " + targetBase);

                        BufferedReader reader = new BufferedReader(
                            new InputStreamReader(conn.getInputStream(), "UTF-8")
                        );
                        String line;
                        String eventType = "message";
                        StringBuilder dataBuf = new StringBuilder();

                        while (running && (line = reader.readLine()) != null) {
                            if (line.isEmpty()) {
                                if (dataBuf.length() > 0) {
                                    dispatchEvent(eventType, dataBuf.toString());
                                    dataBuf.setLength(0);
                                }
                                eventType = "message";
                            } else if (line.startsWith("event:")) {
                                eventType = line.substring(6).trim();
                            } else if (line.startsWith("data:")) {
                                if (dataBuf.length() > 0) dataBuf.append('\n');
                                dataBuf.append(line.substring(5).trim());
                            }
                        }
                        reader.close();
                        if (running) {
                            notifyStatus(false, "连接已断开，重连中...");
                        }
                    } catch (Exception e) {
                        if (running) {
                            String msg = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                            notifyStatus(false, "重连中: " + msg);
                        }
                    } finally {
                        activeConn = null;
                        if (conn != null) {
                            try { conn.disconnect(); } catch (Exception ignored) {}
                        }
                    }

                    if (running) {
                        try { Thread.sleep(3000); } catch (InterruptedException ignored) { break; }
                    }
                }
            }
        }, "ddo-orb-sse");
        sseThread.setDaemon(true);
        sseThread.start();
    }

    private synchronized void stopSseLoop() {
        running = false;
        HttpURLConnection conn = activeConn;
        activeConn = null;
        if (conn != null) {
            try { conn.disconnect(); } catch (Exception ignored) {}
        }
        if (sseThread != null) {
            sseThread.interrupt();
            sseThread = null;
        }
    }

    private void dispatchEvent(final String eventType, final String jsonData) {
        if ("init".equals(eventType) || "client_update".equals(eventType)) {
            try {
                JSONObject obj = new JSONObject(jsonData);
                String serverHash = obj.optString("clientHash", "");
                boolean force = obj.optBoolean("force", false);
                if (force || (!serverHash.isEmpty() && !serverHash.equals(localClientHash))) {
                    triggerOtaSync(currentHost, serverHash);
                    if ("client_update".equals(eventType)) return;
                }
            } catch (Exception ignored) {}
            if ("client_update".equals(eventType)) return;
        }
        if (!pageReady || webView == null) return;
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (webView == null) return;
                String js = "if(window.DdoOrbOnNativeEvent){window.DdoOrbOnNativeEvent("
                    + JSONObject.quote(eventType) + ","
                    + JSONObject.quote(jsonData) + ");}";
                webView.evaluateJavascript(js, null);
            }
        });
    }

    private void notifyStatus(final boolean connected, final String detail) {
        if (!pageReady || webView == null) return;
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (webView == null) return;
                String js = "if(window.DdoOrbOnNativeStatus){window.DdoOrbOnNativeStatus("
                    + (connected ? "true" : "false") + ","
                    + JSONObject.quote(detail == null ? "" : detail) + ");}";
                webView.evaluateJavascript(js, null);
            }
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        applyImmersiveMode();
        if (webView != null) webView.onResume();
        if (pageReady && !running && currentHost != null && !currentHost.isEmpty()) {
            startSseLoop();
        }
    }

    @Override
    protected void onPause() {
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) applyImmersiveMode();
    }

    @Override
    protected void onDestroy() {
        stopSseLoop();
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    @SuppressWarnings("deprecation")
    private void applyImmersiveMode() {
        View decor = getWindow().getDecorView();
        decor.setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_FULLSCREEN
        );
    }

    private String resolveHost() {
        String saved = prefs.getString(KEY_HOST, "");
        if (saved == null || saved.trim().isEmpty()) {
            return BuildConfig.DEFAULT_HOST;
        }
        return saved.trim();
    }

    private class NativeBridge {
        @JavascriptInterface
        public String getHost() {
            return resolveHost();
        }

        @JavascriptInterface
        public void setHost(String host) {
            final String clean = host == null ? "" : host.trim();
            if (clean.isEmpty()) {
                prefs.edit().remove(KEY_HOST).apply();
                currentHost = BuildConfig.DEFAULT_HOST;
            } else {
                prefs.edit().putString(KEY_HOST, clean).apply();
                currentHost = clean;
            }
            startSseLoop();
        }

        @JavascriptInterface
        public boolean hasNativeSse() {
            return true;
        }

        @JavascriptInterface
        public boolean consumeOtaFlag() {
            boolean was = pendingOtaNotice;
            pendingOtaNotice = false;
            return was;
        }
    }
}
