package io.tivi.androidtv;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Log;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.IOException;

/** Affiche l'interface de Tivi, rangée dans l'app, sur Android TV et Google TV. */
public class MainActivity extends Activity {
    private static final String PAGE = "file:///android_asset/index.html";
    /** La page reconnaît l'app à cet objet. */
    private static final String BRIDGE = "TiviAndroid";
    private static final String VLC = "org.videolan.vlc";
    private static long lastCrash = -60_000;

    private WebView web;
    /** Absente si sa page manque à l'app : l'interface propose alors un ordinateur. */
    private volatile Passerelle gateway;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        hideSystemUi();
        final boolean trial = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(trial);

        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        // La page est un fichier de l'app : sans ceci elle ne pourrait lire aucun serveur IPTV.
        settings.setAllowFileAccessFromFileURLs(true);
        settings.setAllowUniversalAccessFromFileURLs(true);
        // Elle n'a en revanche rien à lire dans les fichiers de l'appareil.
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setTextZoom(100);
        // L'interface est dessinée pour 1920 points de large, quelle que soit la densité de l'écran.
        web.setInitialScale(Math.max(1, Math.round(100f * getResources().getDisplayMetrics().widthPixels / 1920f)));

        web.setWebChromeClient(new WebChromeClient() {
            private final Bitmap blank = Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);

            @Override
            public Bitmap getDefaultVideoPoster() {
                return blank;
            }

            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                // Un message peut contenir une adresse avec des identifiants : rien n'est écrit hors essais.
                if (trial) {
                    Log.d("TiviJS", message.message());
                }
                return true;
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // Aucune autre page ne s'ouvre ici : elle aurait les droits de celle de l'app.
                return true;
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // Souvent la mémoire. L'app se rouvre une fois au lieu de se fermer.
                Log.w("Tivi", "Page interrompue, " + (detail.didCrash() ? "erreur" : "mémoire"));
                boolean again = SystemClock.elapsedRealtime() - lastCrash < 60_000;
                lastCrash = SystemClock.elapsedRealtime();
                web = null;
                view.destroy();
                if (again) {
                    finish();
                } else {
                    recreate();
                }
                return true;
            }
        });
        try {
            gateway = new Passerelle(this, this::tell);
        } catch (IOException absent) {
            Log.w("Tivi", "Page de la passerelle absente");
        }
        web.addJavascriptInterface(new Bridge(), BRIDGE);
        setContentView(web);
        web.requestFocus();
        web.loadUrl(PAGE);
    }

    /** Un message pour la page, déjà en JSON. */
    private void tell(String event) {
        runOnUiThread(() -> {
            if (web != null) {
                web.evaluateJavascript("window.__tiviGateway&&window.__tiviGateway(" + event + ")", null);
            }
        });
    }

    /** Éteinte ou en veille, la télé ne sert plus sa page. */
    @Override
    protected void onStart() {
        super.onStart();
        if (gateway != null) {
            gateway.visible(true);
        }
    }

    @Override
    protected void onStop() {
        if (gateway != null) {
            gateway.visible(false);
        }
        super.onStop();
    }

    private void hideSystemUi() {
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        );
    }

    /** Android garde Retour et ☰ pour lui : la page les reçoit d'ici. */
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (web == null) {
            return super.dispatchKeyEvent(event);
        }
        boolean down = event.getAction() == KeyEvent.ACTION_DOWN;
        if (event.getKeyCode() == KeyEvent.KEYCODE_BACK) {
            web.evaluateJavascript(
                "(function(){var e=new KeyboardEvent('" + (down ? "keydown" : "keyup")
                    + "',{key:'GoBack',repeat:" + (event.getRepeatCount() > 0)
                    + ",bubbles:true,cancelable:true});"
                    + "Object.defineProperty(e,'keyCode',{value:27});Object.defineProperty(e,'which',{value:27});"
                    + "(document.activeElement||document.body||window).dispatchEvent(e)})()",
                null);
            return true;
        }
        if (event.getKeyCode() == KeyEvent.KEYCODE_MENU) {
            if (down && event.getRepeatCount() == 0) {
                web.evaluateJavascript("window.dispatchEvent(new Event('tivi-menu'))", null);
            }
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) {
            hideSystemUi();
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (web != null) {
            web.onPause();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) {
            web.onResume();
            // Redemander le focus à une page qui l'a déjà ramènerait la sélection au premier bouton.
            if (!web.hasFocus()) {
                web.requestFocus();
            }
        }
    }

    @Override
    protected void onDestroy() {
        if (gateway != null) {
            gateway.end();
            gateway = null;
        }
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    /** Tout ce que la page peut demander à l'app. */
    private final class Bridge {
        @JavascriptInterface
        public void exit() {
            runOnUiThread(MainActivity.this::finish);
        }

        @JavascriptInterface
        public void gateway(boolean on) {
            Passerelle now = gateway;
            if (now != null) {
                now.want(on);
            }
        }

        @JavascriptInterface
        public void gatewayAnswer(double id, int status, String body) {
            Passerelle now = gateway;
            if (now != null) {
                now.answer((long) id, status, body);
            }
        }

        /**
         * Confie un titre à VLC, et à aucune autre app : l'adresse contient les identifiants de la playlist.
         * Elle n'est jamais écrite dans le journal.
         */
        @JavascriptInterface
        public String openVlc(String url, String title, double positionMs) {
            Uri address = Uri.parse(url == null ? "" : url);
            if (!"http".equalsIgnoreCase(address.getScheme()) && !"https".equalsIgnoreCase(address.getScheme())) {
                return "failed";
            }
            Intent open = new Intent(Intent.ACTION_VIEW)
                .setPackage(VLC)
                .setDataAndType(address, "video/*")
                .putExtra("title", title);
            if (positionMs > 0) {
                open.putExtra("position", (long) positionMs);
            }
            try {
                startActivity(open);
                return "ok";
            } catch (ActivityNotFoundException absent) {
                return "absent";
            } catch (RuntimeException refused) {
                return "failed";
            }
        }
    }
}
