package app.hoopcam;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.speech.tts.TextToSpeech;
import android.util.Base64;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/** Shows the packed website full screen and lends it the camera, a voice, the gallery and sharing. */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net"; // reserved by Google for packed files
    private static final int ASK_CAMERA = 1, PICK_FILE = 2;

    private WebView web;
    private TextToSpeech tts;
    private volatile boolean ttsReady;
    private PermissionRequest waitingCamera;
    private ValueCallback<Uri[]> waitingFile;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.back));
        setContentView(web);
        tts = new TextToSpeech(this, status -> ttsReady = status == TextToSpeech.SUCCESS);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setTextZoom(100);
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
        web.addJavascriptInterface(new Bridge(), "HoopApp");
        web.setWebViewClient(new PackedFiles());
        web.setWebChromeClient(new Chrome());
        web.loadUrl("https://" + HOST + "/index.html");
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) web.setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    @Override protected void onPause() { web.onPause(); if (ttsReady) tts.stop(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); }
    @Override protected void onDestroy() { tts.shutdown(); web.destroy(); super.onDestroy(); }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        web.evaluateJavascript("globalThis.hoopcam?.back() ?? false", left -> { if (!"true".equals(left)) moveTaskToBack(true); });
    }

    /** Serves the packed files. Everything else is refused, so the page never goes online. */
    private class PackedFiles extends WebViewClient {
        private final Map<String, String> types = new HashMap<>();

        PackedFiles() {
            types.put("html", "text/html");
            types.put("css", "text/css");
            types.put("js", "text/javascript");
            types.put("mjs", "text/javascript");
            types.put("wasm", "application/wasm");
            types.put("png", "image/png");
            types.put("jpg", "image/jpeg");
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            String scheme = url.getScheme();
            if ("blob".equals(scheme) || "data".equals(scheme)) return null;
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-cache");
            if (HOST.equals(url.getHost()) && url.getPath() != null) {
                String path = url.getPath().equals("/") ? "/index.html" : url.getPath();
                String type = types.getOrDefault(path.substring(path.lastIndexOf('.') + 1), "application/octet-stream");
                try {
                    InputStream in = getAssets().open("www" + path);
                    headers.put("Content-Length", String.valueOf(in.available()));
                    return new WebResourceResponse(type, type.startsWith("text/") ? "utf-8" : null, 200, "OK", headers, in);
                } catch (IOException missing) { /* answered below */ }
            }
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", headers, new ByteArrayInputStream(new byte[0]));
        }

        // The page's own process crashed (graphics or memory): start the page again instead of closing the app.
        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            recreate();
            return true;
        }

        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (HOST.equals(request.getUrl().getHost())) return false;
            if ("https".equals(request.getUrl().getScheme())) open(new Intent(Intent.ACTION_VIEW, request.getUrl()));
            return true;
        }
    }

    private void open(Intent intent) {
        try { startActivity(intent); } catch (ActivityNotFoundException none) { /* no app can show it */ }
    }

    private class Chrome extends WebChromeClient {
        @Override public void onPermissionRequest(PermissionRequest request) {
            boolean camera = request.getResources().length == 1
                && PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(request.getResources()[0])
                && HOST.equals(request.getOrigin().getHost());
            if (!camera) { request.deny(); return; }
            if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) { request.grant(request.getResources()); return; }
            waitingCamera = request;
            requestPermissions(new String[] { Manifest.permission.CAMERA }, ASK_CAMERA);
        }

        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> done, FileChooserParams params) {
            if (waitingFile != null) waitingFile.onReceiveValue(null);
            waitingFile = done;
            try { startActivityForResult(params.createIntent(), PICK_FILE); } catch (ActivityNotFoundException none) {
                waitingFile = null;
                return false;
            }
            return true;
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        if (code != ASK_CAMERA || waitingCamera == null) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) waitingCamera.grant(waitingCamera.getResources());
        else waitingCamera.deny();
        waitingCamera = null;
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (code != PICK_FILE || waitingFile == null) return;
        waitingFile.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        waitingFile = null;
    }

    /** What js/native.js and js/coach.js can call. Only our own packed page ever loads here. */
    private class Bridge {
        @JavascriptInterface public void keepAwake(boolean on) {
            runOnUiThread(() -> {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }

        @JavascriptInterface public boolean hasVoice(String language) {
            return ttsReady && tts.isLanguageAvailable(new Locale(language)) >= TextToSpeech.LANG_AVAILABLE;
        }

        @JavascriptInterface public boolean speaking() { return ttsReady && tts.isSpeaking(); }

        @JavascriptInterface public void speak(String text, String language, float pitch, float rate) {
            if (!hasVoice(language)) return;
            tts.setLanguage(new Locale(language));
            tts.setPitch(pitch);
            tts.setSpeechRate(rate);
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "coach");
        }

        // Saving a video: saveStart, savePart for every piece, saveEnd. It shows in the gallery only when whole.
        @JavascriptInterface public String saveStart(String name, String type) {
            boolean video = type.startsWith("video/");
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            v.put(MediaStore.MediaColumns.MIME_TYPE, type);
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, (video ? "Movies" : "Pictures") + "/HoopCam");
            v.put(MediaStore.MediaColumns.IS_PENDING, 1);
            try {
                Uri uri = getContentResolver().insert(video ? MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                    : MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
                return uri == null ? "" : uri.toString();
            } catch (RuntimeException failed) { return ""; }
        }

        @JavascriptInterface public boolean savePart(String address, String base64) {
            Uri uri = Uri.parse(address);
            try (OutputStream out = getContentResolver().openOutputStream(uri, "wa")) {
                out.write(Base64.decode(base64, Base64.DEFAULT));
                return true;
            } catch (IOException | RuntimeException failed) {
                try { getContentResolver().delete(uri, null, null); } catch (RuntimeException gone) { /* nothing to clean */ }
                return false;
            }
        }

        @JavascriptInterface public boolean saveEnd(String address) {
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.IS_PENDING, 0);
            try {
                ContentResolver files = getContentResolver();
                return files.update(Uri.parse(address), v, null, null) == 1;
            } catch (RuntimeException failed) { return false; }
        }

        @JavascriptInterface public void share(String address, String type) {
            Intent send = new Intent(Intent.ACTION_SEND).setType(type)
                .putExtra(Intent.EXTRA_STREAM, Uri.parse(address)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            runOnUiThread(() -> open(Intent.createChooser(send, null)));
        }
    }
}
