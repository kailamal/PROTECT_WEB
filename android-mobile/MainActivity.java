package ph.protect.mobile;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START = "https://" + HOST + "/mobileapp/mobile.html";
    private WebView webView;

    private static String mimeType(String file) {
        int dot = file.lastIndexOf('.');
        switch (dot < 0 ? "" : file.substring(dot + 1)) {
            case "html": return "text/html";
            case "css": return "text/css";
            case "js": return "text/javascript";
            case "png": return "image/png";
            case "jpg": return "image/jpeg";
            default: return null;
        }
    }

    private static boolean isAppUrl(Uri url) {
        return "https".equals(url.getScheme()) && HOST.equals(url.getHost())
            && url.getPort() == -1;
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        webView = new WebView(this);
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setAllowFileAccess(false);
        webView.getSettings().setAllowContentAccess(false);
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !isAppUrl(request.getUrl());
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!isAppUrl(url)) {
                    return null;
                }
                String file = url.getPath().substring(1);
                String type = mimeType(file);
                if (!file.contains("..") && type != null) {
                    try {
                        String encoding = type.startsWith("text/") ? "UTF-8" : null;
                        return new WebResourceResponse(type, encoding, getAssets().open(file));
                    } catch (IOException ignored) {
                        // Return a local 404 for missing packaged files.
                    }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
        });
        setContentView(webView);
        if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) {
            webView.loadUrl(START);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        webView.saveState(state);
    }

    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }
}
