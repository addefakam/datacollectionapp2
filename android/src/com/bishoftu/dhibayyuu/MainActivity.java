package com.bishoftu.dhibayyuu;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

/**
 * Dhibayyuu Sub-City — Android shell around the Next.js data-collection app.
 *
 * First launch: ask for the server address (the same one the user opens in
 * Chrome), store it on the device, then load it in a full WebView. Later
 * launches open the saved address directly. The error screen offers Retry
 * and Change-server-address so a typo or a moved server is never a dead end.
 *
 * Deliberately pure android.* (no AndroidX): compiles with javac/ECJ against
 * android.jar only and runs on Android 5.0+ / Huawei HarmonyOS 4.x WebView.
 */
public class MainActivity extends Activity {

    private static final String PREFS = "dhibayyuu";
    private static final String KEY_URL = "server_url";
    private static final int REQ_FILE = 41;

    private WebView web;
    private ProgressBar topBar;
    private View loading;
    private View errorView;
    private TextView errorMsg;
    private ValueCallback<Uri[]> fileCallback;
    private boolean webActive = false;
    private Bundle restoredState;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        restoredState = savedInstanceState;
        String saved = prefs().getString(KEY_URL, "");
        if (TextUtils.isEmpty(saved)) {
            showSetup();
        } else {
            startWeb(saved);
        }
    }

    private SharedPreferences prefs() {
        return getSharedPreferences(PREFS, MODE_PRIVATE);
    }

    // ------------------------------------------------------------------
    // Server setup screen
    // ------------------------------------------------------------------

    private void showSetup() {
        webActive = false;
        setContentView(R.layout.activity_server);
        final EditText input = (EditText) findViewById(R.id.server_input);
        Button save = (Button) findViewById(R.id.server_save);

        String last = prefs().getString(KEY_URL, "");
        if (!TextUtils.isEmpty(last)) {
            input.setText(last);
            input.setSelection(last.length());
        }

        save.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                String url = normalize(input.getText().toString());
                if (url == null) {
                    Toast.makeText(MainActivity.this, R.string.server_invalid, Toast.LENGTH_LONG).show();
                    return;
                }
                prefs().edit().putString(KEY_URL, url).apply();
                startWeb(url);
            }
        });
    }

    /**
     * Accepts "192.168.1.10:3000", "http://192.168.1.10:3000/",
     * "myserver.com" etc. and returns a clean URL, or null if unparseable.
     */
    private String normalize(String raw) {
        String s = raw == null ? "" : raw.trim();
        if (s.length() == 0) return null;
        if (!s.startsWith("http://") && !s.startsWith("https://")) {
            s = "http://" + s;
        }
        while (s.endsWith("/")) {
            s = s.substring(0, s.length() - 1);
        }
        try {
            Uri u = Uri.parse(s);
            String host = u.getHost();
            String scheme = u.getScheme();
            if (host == null || host.length() == 0) return null;
            if (!"http".equals(scheme) && !"https".equals(scheme)) return null;
            return s;
        } catch (Exception e) {
            return null;
        }
    }

    // ------------------------------------------------------------------
    // WebView stage
    // ------------------------------------------------------------------

    @SuppressLint("SetJavaScriptEnabled")
    private void startWeb(final String url) {
        setContentView(R.layout.activity_main);
        web = (WebView) findViewById(R.id.web);
        topBar = (ProgressBar) findViewById(R.id.top_progress);
        loading = findViewById(R.id.loading);
        errorView = findViewById(R.id.error);
        errorMsg = (TextView) findViewById(R.id.error_msg);

        Button retry = (Button) findViewById(R.id.error_retry);
        Button change = (Button) findViewById(R.id.error_change);
        retry.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                errorView.setVisibility(View.GONE);
                loading.setVisibility(View.VISIBLE);
                web.reload();
            }
        });
        change.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                showSetup();
            }
        });

        WebSettings st = web.getSettings();
        st.setJavaScriptEnabled(true);
        st.setDomStorageEnabled(true);
        st.setDatabaseEnabled(true);
        st.setMediaPlaybackRequiresUserGesture(false);
        st.setSupportZoom(false);
        st.setUseWideViewPort(true);
        st.setLoadWithOverviewMode(true);

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        if (Build.VERSION.SDK_INT >= 21) {
            cm.setAcceptThirdPartyCookies(web, true);
        }

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String u) {
                return handleLink(u);
            }

            @Override
            public void onPageStarted(WebView view, String u, android.graphics.Bitmap favicon) {
                errorView.setVisibility(View.GONE);
            }

            @Override
            public void onPageFinished(WebView view, String u) {
                topBar.setVisibility(View.GONE);
                loading.setVisibility(View.GONE);
                CookieManager.getInstance().flush();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                if (Build.VERSION.SDK_INT >= 23 && req != null && req.isForMainFrame()) {
                    showError(String.valueOf(err.getDescription()));
                }
            }

            @SuppressWarnings("deprecation")
            @Override
            public void onReceivedError(WebView view, int code, String desc, String failingUrl) {
                // Legacy devices (API < 23): only surface main-frame failures
                if (Build.VERSION.SDK_INT < 23 && desc != null && desc.contains("net::") && sameHost(failingUrl)) {
                    showError(desc);
                }
            }

            @Override
            public void onReceivedSslError(WebView view, final SslErrorHandler handler, SslError error) {
                // Local/self-hosted deployments often use self-signed certs;
                // never continue silently — the user decides.
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle(R.string.ssl_title)
                        .setMessage(R.string.ssl_msg)
                        .setPositiveButton(R.string.ssl_proceed, new android.content.DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(android.content.DialogInterface d, int which) {
                                handler.proceed();
                            }
                        })
                        .setNegativeButton(android.R.string.cancel, new android.content.DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(android.content.DialogInterface d, int which) {
                                handler.cancel();
                                showError("Certificate not trusted");
                            }
                        })
                        .show();
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int p) {
                topBar.setProgress(p);
                topBar.setVisibility(p >= 100 ? View.GONE : View.VISIBLE);
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCallback != null) {
                    fileCallback.onReceiveValue(null);
                }
                fileCallback = cb;
                try {
                    startActivityForResult(params.createIntent(), REQ_FILE);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });

        webActive = true;
        errorView.setVisibility(View.GONE);
        loading.setVisibility(View.VISIBLE);
        if (restoredState != null) {
            web.restoreState(restoredState);
        } else {
            web.loadUrl(url);
        }
    }

    private boolean sameHost(String u) {
        try {
            Uri a = Uri.parse(u == null ? "" : u);
            Uri b = Uri.parse(prefs().getString(KEY_URL, "http://invalid.local"));
            return a.getHost() != null && a.getHost().equals(b.getHost());
        } catch (Exception e) {
            return false;
        }
    }

    /** Keep the app's own server in the WebView; open everything else outside. */
    private boolean handleLink(String u) {
        if (u == null) return false;
        Uri uri = Uri.parse(u);
        String scheme = uri.getScheme();
        if ("http".equals(scheme) || "https".equals(scheme)) {
            String host = uri.getHost();
            String own = Uri.parse(prefs().getString(KEY_URL, "http://invalid.local")).getHost();
            if (host != null && host.equals(own)) return false;
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
            } catch (Exception ignored) {
            }
            return true;
        }
        if ("mailto".equals(scheme) || "tel".equals(scheme) || "sms".equals(scheme) || "intent".equals(scheme)) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
            } catch (Exception ignored) {
            }
            return true;
        }
        return false;
    }

    private void showError(String msg) {
        topBar.setVisibility(View.GONE);
        loading.setVisibility(View.GONE);
        errorMsg.setText(msg);
        errorView.setVisibility(View.VISIBLE);
    }

    // ------------------------------------------------------------------
    // Lifecycle
    // ------------------------------------------------------------------

    @Override
    public void onBackPressed() {
        if (webActive && web != null && web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webActive && web != null) {
            web.saveState(outState);
        }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == REQ_FILE && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data));
            fileCallback = null;
        } else {
            super.onActivityResult(req, res, data);
        }
    }
}
