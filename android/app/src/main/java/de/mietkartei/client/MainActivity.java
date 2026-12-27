package de.mietkartei.client;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.CompletableFuture;

public final class MainActivity extends Activity {
    private static final int SELECT_UPLOAD = 1;
    private static final int SAVE_DOWNLOAD = 2;
    private FrameLayout root;
    private LinearLayout status;
    private ProgressBar progress;
    private TextView message;
    private Button retry;
    private WebView web;
    private volatile LocalRuntime.Connection connection;
    private ValueCallback<Uri[]> fileSelection;
    private Download pendingDownload;

    private record Download(String url, String cookie) {}

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        makeScreen();
        start(state == null ? null : state.getBundle("browser"));
    }

    private void makeScreen() {
        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.surface));
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                var bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            } else {
                view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return insets;
        });
        status = new LinearLayout(this);
        status.setOrientation(LinearLayout.VERTICAL);
        status.setGravity(Gravity.CENTER);
        status.setBackgroundColor(getColor(R.color.surface));
        status.setPadding(24, 24, 24, 24);

        progress = new ProgressBar(this);
        status.addView(progress);
        message = new TextView(this);
        message.setTextColor(getColor(R.color.heading));
        message.setTextSize(17);
        message.setGravity(Gravity.CENTER);
        status.addView(message);
        retry = new Button(this);
        retry.setText(R.string.retry);
        retry.setOnClickListener(view -> start(null));
        status.addView(retry);

        root.addView(status, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
    }

    private void start(Bundle browserState) {
        message.setText(R.string.starting);
        progress.setVisibility(View.VISIBLE);
        retry.setVisibility(View.GONE);
        status.setVisibility(View.VISIBLE);
        LocalRuntime.connect(this).whenComplete((local, error) -> runOnUiThread(() -> {
            if (isDestroyed() || isFinishing()) return;
            if (error != null) {
                showError();
                return;
            }
            connection = local;
            CookieManager.getInstance().setCookie(local.origin(), local.cookie()
                    + "; Path=/; HttpOnly; SameSite=Strict", saved -> {
                if (isDestroyed() || isFinishing()) return;
                if (Boolean.TRUE.equals(saved)) openWeb(browserState);
                else showError();
            });
        }));
    }

    // The local Svelte interface needs JavaScript. External navigations never load in this WebView.
    @android.annotation.SuppressLint("SetJavaScriptEnabled")
    private void openWeb(Bundle browserState) {
        if (web != null) {
            root.removeView(web);
            web.destroy();
        }
        web = new WebView(this);
        web.setBackgroundColor(Color.WHITE);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (isLocal(url)) return !connection.process().isAlive();
                if (request.isForMainFrame() && request.hasGesture()) {
                    Toast.makeText(MainActivity.this, R.string.local_only, Toast.LENGTH_SHORT).show();
                }
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                String scheme = url.getScheme();
                if (("http".equals(scheme) || "https".equals(scheme)) && !isLocal(url)) {
                    return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden",
                            java.util.Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
                }
                return null;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (view == web && isLocal(Uri.parse(url)) && connection.process().isAlive()
                        && retry.getVisibility() != View.VISIBLE) status.setVisibility(View.GONE);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (view == web && request.isForMainFrame()) showError();
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                    FileChooserParams params) {
                if (fileSelection != null) fileSelection.onReceiveValue(null);
                fileSelection = callback;
                try {
                    startActivityForResult(params.createIntent(), SELECT_UPLOAD);
                } catch (ActivityNotFoundException exception) {
                    fileSelection.onReceiveValue(null);
                    fileSelection = null;
                }
                return true;
            }
        });
        web.setDownloadListener((url, agent, disposition, mime, size) -> {
            if (isLocal(Uri.parse(url))) chooseDownload(url, disposition, mime);
        });
        root.addView(web, 0, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        if (browserState == null || web.restoreState(browserState) == null) {
            web.loadUrl(connection.origin());
        }
    }

    private boolean isLocal(Uri uri) {
        return connection != null && connection.origin().equals(uri.getScheme() + "://" + uri.getAuthority());
    }

    private void showError() {
        message.setText(R.string.start_error);
        progress.setVisibility(View.GONE);
        retry.setVisibility(View.VISIBLE);
        status.setVisibility(View.VISIBLE);
        if (web != null) web.setVisibility(View.GONE);
    }

    private void chooseDownload(String url, String disposition, String mime) {
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType(mime == null || mime.isEmpty() ? "application/octet-stream" : mime)
                .putExtra(Intent.EXTRA_TITLE, URLUtil.guessFileName(url, disposition, mime));
        pendingDownload = new Download(url, CookieManager.getInstance().getCookie(url));
        try {
            startActivityForResult(intent, SAVE_DOWNLOAD);
        } catch (ActivityNotFoundException exception) {
            pendingDownload = null;
            Toast.makeText(this, R.string.download_error, Toast.LENGTH_LONG).show();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == SELECT_UPLOAD && fileSelection != null) {
            fileSelection.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            fileSelection = null;
        } else if (requestCode == SAVE_DOWNLOAD) {
            Download download = pendingDownload;
            pendingDownload = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null && download != null) {
                Uri target = data.getData();
                CompletableFuture.runAsync(() -> saveDownload(download, target));
            }
        }
    }

    private void saveDownload(Download download, Uri target) {
        HttpURLConnection request = null;
        try {
            request = (HttpURLConnection) new URL(download.url()).openConnection();
            request.setInstanceFollowRedirects(false);
            request.setConnectTimeout(5000);
            request.setReadTimeout(30000);
            if (download.cookie() != null) request.setRequestProperty("Cookie", download.cookie());
            if (request.getResponseCode() != 200) throw new IOException("Download failed");
            try (var source = request.getInputStream();
                 var destination = getContentResolver().openOutputStream(target)) {
                if (destination == null) throw new IOException("Could not open document");
                byte[] buffer = new byte[32768];
                int count;
                while ((count = source.read(buffer)) != -1) destination.write(buffer, 0, count);
            }
            runOnUiThread(() -> Toast.makeText(this, R.string.download_saved, Toast.LENGTH_SHORT).show());
        } catch (IOException exception) {
            runOnUiThread(() -> Toast.makeText(this, R.string.download_error, Toast.LENGTH_LONG).show());
        } finally {
            if (request != null) request.disconnect();
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (web != null) {
            Bundle browser = new Bundle();
            web.saveState(browser);
            state.putBundle("browser", browser);
        }
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (fileSelection != null) fileSelection.onReceiveValue(null);
        if (web != null) {
            root.removeView(web);
            web.destroy();
        }
        super.onDestroy();
    }
}
