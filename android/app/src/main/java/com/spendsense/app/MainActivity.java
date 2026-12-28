package com.spendsense.app;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.spendsense.app.logic.WindowInsetsLogic;
import com.spendsense.app.plugins.sms.SmsReaderPlugin;
import com.spendsense.app.plugins.sms.SmsSenderPlugin;
import com.spendsense.app.plugins.ocr.OcrScannerPlugin;
import com.spendsense.app.plugins.voice.VoiceInputPlugin;
import com.spendsense.app.plugins.quickadd.QuickAddPlugin;
import com.spendsense.app.plugins.privacy.PrivacyScreenPlugin;
import com.spendsense.app.plugins.contacts.ContactPickerPlugin;
import com.spendsense.app.plugins.downloads.DownloadsPlugin;
import org.json.JSONObject;
import java.io.File;

public class MainActivity extends BridgeActivity {

    private String currentTheme = "light";
    private String lastInsetsPayloadJson = null;
    // JS bridges are registered once; onResume only re-runs the (guarded) observer script
    private boolean jsBridgesRegistered = false;

    private static final String[] LOG_FILES = {"app_log_1.log", "app_log_2.log", "app_log_3.log"};
    private static final long MAX_FILE_SIZE = 160 * 1024; // 160 KB

    public class ThemeJavascriptInterface {
        @JavascriptInterface
        public void onThemeChanged(String theme) {
            if (theme != null) {
                applyTheme(theme);
            }
        }
    }

    public class SecurityJavascriptInterface {
        @JavascriptInterface
        public void setFlagSecure(boolean enable) {
            setWindowSecure(enable);
        }

        @JavascriptInterface
        public boolean isFlagSecureEnabled() {
            int flags = getWindow().getAttributes().flags;
            return (flags & WindowManager.LayoutParams.FLAG_SECURE) != 0;
        }
    }

    public class StorageJavascriptInterface {
        @JavascriptInterface
        public long getFreeDiskSpaceBytes() {
            try {
                android.os.StatFs stat = new android.os.StatFs(android.os.Environment.getDataDirectory().getAbsolutePath());
                return stat.getAvailableBytes();
            } catch (Exception e) {
                return -1;
            }
        }
    }

    public void setWindowSecure(boolean enable) {
        runOnUiThread(() -> {
            if (enable) {
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            } else {
                getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
            }
            getSharedPreferences("SpendSensePrefs", MODE_PRIVATE)
                .edit()
                .putBoolean("flag_secure_enabled", enable)
                .apply();
        });
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        setupNativeCrashHandler();

        supportRequestWindowFeature(android.view.Window.FEATURE_NO_TITLE);
        // Configure edge-to-edge layout while explicitly applying systemBars/cutout/IME margins on WebView
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }

        // Restore FLAG_SECURE window privacy protection if enabled
        SharedPreferences prefs = getSharedPreferences("SpendSensePrefs", MODE_PRIVATE);
        boolean isSecure = prefs.getBoolean("flag_secure_enabled", false);
        if (isSecure) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        }

        // Initially default to light mode to match first-launch app default
        updateSystemBars(false);

        registerPlugin(SmsReaderPlugin.class);
        registerPlugin(SmsSenderPlugin.class);
        registerPlugin(OcrScannerPlugin.class);
        registerPlugin(VoiceInputPlugin.class);
        registerPlugin(QuickAddPlugin.class);
        registerPlugin(PrivacyScreenPlugin.class);
        registerPlugin(ContactPickerPlugin.class);
        registerPlugin(DownloadsPlugin.class);

        // Cancel the removed no-op daily background job left over from earlier installs
        try {
            androidx.work.WorkManager.getInstance(this).cancelUniqueWork("SpendSenseReminderWork");
        } catch (Exception ignored) {}

        super.onCreate(savedInstanceState);

        if (getSupportActionBar() != null) {
            getSupportActionBar().hide();
        }

        setupHardwareBackButton();
        installRendererRecovery();
        installEdgeToEdgeInsetsBridge();
        setupWebViewThemeObserver();
        dispatchWidgetIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        dispatchWidgetIntent(intent);
    }

    private void dispatchWidgetIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getStringExtra("action");
        Uri data = intent.getData();
        String url = data != null ? data.toString() : null;
        if ((action == null || action.isEmpty()) && url == null) return;
        if (getBridge() != null && getBridge().getWebView() != null) {
            try {
                JSONObject payload = new JSONObject();
                if (action != null) payload.put("action", action);
                if (url != null) payload.put("url", url);
                String categoryId = intent.getStringExtra("category_id");
                if (categoryId != null) payload.put("categoryId", categoryId);
                payload.put("source", intent.getStringExtra("source") != null ? intent.getStringExtra("source") : "widget");
                String js = "(function(){var d=" + payload.toString() + ";window.__SpendSensePendingDeepLink__=d;window.dispatchEvent(new CustomEvent('spendsense:deep-link',{detail:d}));})();";
                getBridge().getWebView().post(() -> getBridge().getWebView().evaluateJavascript(js, null));
            } catch (Exception ignored) {}
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        if (currentTheme == null || "system".equalsIgnoreCase(currentTheme)) {
            updateSystemBars(isSystemDarkMode());
        }
        installEdgeToEdgeInsetsBridge();
        setupWebViewThemeObserver();
        if (getBridge() != null && getBridge().getWebView() != null) {
            final WebView webView = getBridge().getWebView();
            ViewCompat.requestApplyInsets(webView);
            // Some WebView builds drop their painted tiles while the app is in the background
            // and show a blank page on return until something forces a redraw.
            webView.postDelayed(webView::invalidate, 120);
        }
    }

    /**
     * If Android kills the WebView's renderer process while the app is in the background
     * (low memory), the WebView is left blank for good. Rebuild the activity instead, which
     * reloads the app with all data intact (it lives in SQLite, not in the page).
     */
    private void installRendererRecovery() {
        if (getBridge() == null) return;
        getBridge().addWebViewListener(new com.getcapacitor.WebViewListener() {
            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                runOnUiThread(MainActivity.this::recreate);
                return true;
            }
        });
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (currentTheme == null || "system".equalsIgnoreCase(currentTheme)) {
            int nightMode = newConfig.uiMode & Configuration.UI_MODE_NIGHT_MASK;
            updateSystemBars(nightMode == Configuration.UI_MODE_NIGHT_YES);
        }
        if (getBridge() != null && getBridge().getWebView() != null) {
            ViewCompat.requestApplyInsets(getBridge().getWebView());
        }
    }

    private boolean isSystemDarkMode() {
        int nightMode = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        return nightMode == Configuration.UI_MODE_NIGHT_YES;
    }

    public void applyTheme(String theme) {
        currentTheme = theme;
        if ("dark".equalsIgnoreCase(theme)) {
            updateSystemBars(true);
        } else if ("light".equalsIgnoreCase(theme)) {
            updateSystemBars(false);
        } else {
            updateSystemBars(isSystemDarkMode());
        }
    }

    public void updateSystemBars(boolean isDark) {
        runOnUiThread(() -> {
            int barColor = isDark ? 0xFF0A0A0D : 0xFFF2F2F6;
            View decorView = getWindow().getDecorView();
            decorView.setBackgroundColor(barColor);
            View contentView = findViewById(android.R.id.content);
            if (contentView != null) {
                contentView.setBackgroundColor(barColor);
            }
            // The WebView sits below the status bar (top margin), so whatever is behind it
            // shows through there. Its parent layouts take android:background from the
            // DayNight theme, which follows the phone, not the app. With the phone in dark
            // mode and the app in light mode that strip was black under dark icons, which hid
            // the clock and battery. Paint the whole parent chain in the app's own colour.
            if (getBridge() != null && getBridge().getWebView() != null) {
                android.view.ViewParent p = getBridge().getWebView().getParent();
                while (p instanceof View) {
                    ((View) p).setBackgroundColor(barColor);
                    if (p == decorView) break;
                    p = p.getParent();
                }
            }
            if (Build.VERSION.SDK_INT < 35) {
                getWindow().setStatusBarColor(barColor);
                getWindow().setNavigationBarColor(barColor);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                getWindow().setStatusBarContrastEnforced(false);
                getWindow().setNavigationBarContrastEnforced(false);
            }
            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), decorView);
            if (controller != null) {
                // Light mode: dark status/nav icons (true); Dark mode: light icons (false)
                controller.setAppearanceLightStatusBars(!isDark);
                controller.setAppearanceLightNavigationBars(!isDark);
            }
        });
    }

    private void installEdgeToEdgeInsetsBridge() {
        if (getBridge() == null || getBridge().getWebView() == null) {
            return;
        }
        final WebView webView = getBridge().getWebView();
        ViewCompat.setOnApplyWindowInsetsListener(webView, (v, windowInsets) -> {
            Insets bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
            WindowInsetsLogic.EffectiveMarginsPx eff = WindowInsetsLogic.INSTANCE.computeEffectiveMarginsPx(
                bars.left, bars.top, bars.right, bars.bottom, ime.bottom
            );
            ViewGroup.LayoutParams rawLp = v.getLayoutParams();
            if (rawLp instanceof ViewGroup.MarginLayoutParams) {
                ViewGroup.MarginLayoutParams mlp = (ViewGroup.MarginLayoutParams) rawLp;
                if (mlp.leftMargin != eff.getLeft()
                    || mlp.topMargin != eff.getTop()
                    || mlp.rightMargin != eff.getRight()
                    || mlp.bottomMargin != eff.getBottom()) {
                    mlp.leftMargin = eff.getLeft();
                    mlp.topMargin = eff.getTop();
                    mlp.rightMargin = eff.getRight();
                    mlp.bottomMargin = eff.getBottom();
                    v.setLayoutParams(mlp);
                }
            }
            pushInsetsToWebView(webView, eff);
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(webView);
    }

    private void pushInsetsToWebView(WebView webView, WindowInsetsLogic.EffectiveMarginsPx eff) {
        try {
            float density = getResources().getDisplayMetrics().density;
            double topDp = WindowInsetsLogic.INSTANCE.pxToCssDp(eff.getTop(), density);
            double rightDp = WindowInsetsLogic.INSTANCE.pxToCssDp(eff.getRight(), density);
            double bottomDp = WindowInsetsLogic.INSTANCE.pxToCssDp(eff.getBottom(), density);
            double leftDp = WindowInsetsLogic.INSTANCE.pxToCssDp(eff.getLeft(), density);
            double imeDp = WindowInsetsLogic.INSTANCE.pxToCssDp(eff.getImeBottom(), density);

            JSONObject obj = new JSONObject();
            obj.put("topPx", eff.getTop());
            obj.put("rightPx", eff.getRight());
            obj.put("bottomPx", eff.getBottom());
            obj.put("leftPx", eff.getLeft());
            obj.put("imePx", eff.getImeBottom());
            obj.put("topDp", topDp);
            obj.put("rightDp", rightDp);
            obj.put("bottomDp", bottomDp);
            obj.put("leftDp", leftDp);
            obj.put("imeDp", imeDp);
            obj.put("density", density);
            obj.put("appliedNatively", true);
            lastInsetsPayloadJson = obj.toString();

            String js =
                "(function(d){" +
                "window.__SPENDSENSE_INSETS__=d;" +
                "var r=document.documentElement;" +
                "if(r&&r.style){" +
                "r.style.setProperty('--ss-sys-top',d.topDp+'px');" +
                "r.style.setProperty('--ss-sys-right',d.rightDp+'px');" +
                "r.style.setProperty('--ss-sys-bottom',d.bottomDp+'px');" +
                "r.style.setProperty('--ss-sys-left',d.leftDp+'px');" +
                "r.style.setProperty('--ss-ime-bottom',d.imeDp+'px');" +
                "r.style.setProperty('--ss-inset-top','0px');" +
                "r.style.setProperty('--ss-inset-right','0px');" +
                "r.style.setProperty('--ss-inset-bottom','0px');" +
                "r.style.setProperty('--ss-inset-left','0px');" +
                "}})(" + lastInsetsPayloadJson + ");";
            webView.post(() -> webView.evaluateJavascript(js, null));
        } catch (Exception ignored) {}
    }

    private void setupWebViewThemeObserver() {
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            if (!jsBridgesRegistered) {
                webView.addJavascriptInterface(new ThemeJavascriptInterface(), "AndroidThemeBridge");
                webView.addJavascriptInterface(new SecurityJavascriptInterface(), "AndroidSecurityBridge");
                webView.addJavascriptInterface(new StorageJavascriptInterface(), "AndroidStorageBridge");
                jsBridgesRegistered = true;
            }

            String cachedInsetsSync = lastInsetsPayloadJson != null
                ? "if(window.__SPENDSENSE_INSETS__===undefined){" +
                  "(function(d){window.__SPENDSENSE_INSETS__=d;var r=document.documentElement;" +
                  "if(r&&r.style){r.style.setProperty('--ss-sys-top',d.topDp+'px');r.style.setProperty('--ss-sys-right',d.rightDp+'px');" +
                  "r.style.setProperty('--ss-sys-bottom',d.bottomDp+'px');r.style.setProperty('--ss-sys-left',d.leftDp+'px');" +
                  "r.style.setProperty('--ss-ime-bottom',d.imeDp+'px');" +
                  "r.style.setProperty('--ss-inset-top','0px');r.style.setProperty('--ss-inset-right','0px');" +
                  "r.style.setProperty('--ss-inset-bottom','0px');r.style.setProperty('--ss-inset-left','0px');}})(" + lastInsetsPayloadJson + ");}\n"
                : "";

            String themeObserverScript =
                "(function() {\n" +
                cachedInsetsSync +
                "  function checkAndNotify() {\n" +
                "    var mode = document.documentElement.classList.contains('dark') ? 'dark' :\n" +
                "               document.documentElement.classList.contains('light') ? 'light' :\n" +
                "               (document.documentElement.getAttribute('data-theme') || null);\n" +
                "    if (!mode) {\n" +
                "      try { mode = localStorage.getItem('spendsense_appearance'); } catch(e) {}\n" +
                "    }\n" +
                "    if (mode && window.AndroidThemeBridge && window.AndroidThemeBridge.onThemeChanged) {\n" +
                "      window.AndroidThemeBridge.onThemeChanged(mode);\n" +
                "    }\n" +
                "  }\n" +
                "  checkAndNotify();\n" +
                "  if (!window.__ssThemeObserverAttached) {\n" +
                "    window.__ssThemeObserverAttached = true;\n" +
                "    var observer = new MutationObserver(function() {\n" +
                "      checkAndNotify();\n" +
                "    });\n" +
                "    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-mode', 'class'] });\n" +
                "    window.addEventListener('spendsense:theme-changed', function(e) {\n" +
                "      var resolved = e && e.detail && (e.detail.resolvedMode || e.detail.mode);\n" +
                "      if (resolved && window.AndroidThemeBridge && window.AndroidThemeBridge.onThemeChanged) {\n" +
                "        window.AndroidThemeBridge.onThemeChanged(resolved);\n" +
                "      }\n" +
                "    });\n" +
                "  }\n" +
                "})();";

            webView.post(() -> webView.evaluateJavascript(themeObserverScript, null));
        }
    }

    private void setupHardwareBackButton() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView != null) {
                    webView.evaluateJavascript(
                        "(function() {\n" +
                        "  if (typeof window.__ssHandleBackButton === 'function') {\n" +
                        "    try {\n" +
                        "      var delegated = window.__ssHandleBackButton();\n" +
                        "      if (delegated === 'closed_sheet' || delegated === 'switched_to_home' || delegated === 'exit') {\n" +
                        "        return delegated;\n" +
                        "      }\n" +
                        "    } catch (e) {}\n" +
                        "  }\n" +
                        "  function isVisible(el) {\n" +
                        "    if (!el || el.nodeType !== 1) return false;\n" +
                        "    var cur = el;\n" +
                        "    while (cur && cur.nodeType === 1 && cur !== document.documentElement) {\n" +
                        "      if (cur.hasAttribute('hidden')) return false;\n" +
                        "      if (cur.getAttribute('data-state') === 'closed') return false;\n" +
                        "      if (cur.getAttribute('aria-hidden') === 'true' && (cur === el || (cur.id !== 'root' && cur.id !== 'app'))) return false;\n" +
                        "      var st = window.getComputedStyle(cur);\n" +
                        "      if (!st) return false;\n" +
                        "      if (st.display === 'none' || st.visibility === 'hidden' || st.visibility === 'collapse') return false;\n" +
                        "      var op = parseFloat(st.opacity || '1');\n" +
                        "      if (!isNaN(op) && op <= 0.05) return false;\n" +
                        "      cur = cur.parentElement;\n" +
                        "    }\n" +
                        "    return true;\n" +
                        "  }\n" +
                        "  function getStackZ(el) {\n" +
                        "    var maxZ = 0;\n" +
                        "    var cur = el;\n" +
                        "    while (cur && cur.nodeType === 1 && cur !== document.documentElement) {\n" +
                        "      var st = window.getComputedStyle(cur);\n" +
                        "      if (st && st.position !== 'static') {\n" +
                        "        var z = parseInt(st.zIndex, 10);\n" +
                        "        if (!isNaN(z)) maxZ = z;\n" +
                        "      }\n" +
                        "      cur = cur.parentElement;\n" +
                        "    }\n" +
                        "    return maxZ;\n" +
                        "  }\n" +
                        "  function isInteractiveBtn(btn) {\n" +
                        "    return btn && !btn.disabled && btn.getAttribute('aria-disabled') !== 'true' && isVisible(btn);\n" +
                        "  }\n" +
                        "  try {\n" +
                        "    var dialogs = document.querySelectorAll('[role=\"dialog\"], [role=\"alertdialog\"], [aria-modal=\"true\"], [data-ss-modal], [data-ss-popover]');\n" +
                        "    var topDialog = null;\n" +
                        "    var topZ = -Infinity;\n" +
                        "    for (var i = dialogs.length - 1; i >= 0; i--) {\n" +
                        "      var d = dialogs[i];\n" +
                        "      if (!isVisible(d)) continue;\n" +
                        "      var z = getStackZ(d);\n" +
                        "      if (topDialog === null || (z > topZ && !d.contains(topDialog))) {\n" +
                        "        topDialog = d;\n" +
                        "        topZ = z;\n" +
                        "      }\n" +
                        "    }\n" +
                        "    if (topDialog) {\n" +
                        "      var closeBtn = null;\n" +
                        "      var explicitBtns = topDialog.querySelectorAll('button[aria-label=\"Close sheet\"], button[aria-label=\"Close\"], button[aria-label=\"Dismiss\"], button[aria-label=\"Close modal\"], button[aria-label=\"Close dialog\"], [data-ss-close]');\n" +
                        "      for (var j = 0; j < explicitBtns.length; j++) {\n" +
                        "        if (isInteractiveBtn(explicitBtns[j])) { closeBtn = explicitBtns[j]; break; }\n" +
                        "      }\n" +
                        "      if (!closeBtn) {\n" +
                        "        var allBtns = topDialog.querySelectorAll('button, [role=\"button\"]');\n" +
                        "        var labelRe = /^(close(\\s+(sheet|modal|dialog))?|dismiss|cancel)$/i;\n" +
                        "        for (var k = 0; k < allBtns.length; k++) {\n" +
                        "          var b = allBtns[k];\n" +
                        "          if (!isInteractiveBtn(b)) continue;\n" +
                        "          var lbl = (b.getAttribute('aria-label') || b.getAttribute('title') || '').trim();\n" +
                        "          if (labelRe.test(lbl)) { closeBtn = b; break; }\n" +
                        "        }\n" +
                        "        if (!closeBtn) {\n" +
                        "          var textRe = /^(cancel|close|dismiss)$/i;\n" +
                        "          for (var m = 0; m < allBtns.length; m++) {\n" +
                        "            var tb = allBtns[m];\n" +
                        "            if (!isInteractiveBtn(tb)) continue;\n" +
                        "            var txt = (tb.textContent || '').trim();\n" +
                        "            if (textRe.test(txt)) { closeBtn = tb; break; }\n" +
                        "          }\n" +
                        "        }\n" +
                        "      }\n" +
                        "      if (closeBtn) {\n" +
                        "        closeBtn.click();\n" +
                        "      } else {\n" +
                        "        var target = (document.activeElement && topDialog.contains(document.activeElement)) ? document.activeElement : topDialog;\n" +
                        "        target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true }));\n" +
                        "      }\n" +
                        "      return 'closed_sheet';\n" +
                        "    }\n" +
                        "  } catch (e) {}\n" +
                        "  try {\n" +
                        "    var homeTab = document.getElementById('nav-tab-home');\n" +
                        "    if (homeTab && homeTab.getAttribute('aria-selected') !== 'true') {\n" +
                        "      homeTab.click();\n" +
                        "      return 'switched_to_home';\n" +
                        "    }\n" +
                        "  } catch (e) {}\n" +
                        "  return 'exit';\n" +
                        "})()",
                        value -> {
                            if ("\"exit\"".equals(value != null ? value.trim() : null) && !isFinishing() && !isDestroyed()) {
                                finish();
                            }
                        }
                    );
                } else if (!isFinishing() && !isDestroyed()) {
                    finish();
                }
            }
        });
    }

    private void setupNativeCrashHandler() {
        Thread.UncaughtExceptionHandler defaultHandler = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, throwable) -> {
            try {
                writeNativeCrashLog(thread, throwable);
            } catch (Throwable t) {
                t.printStackTrace();
            }
            if (defaultHandler != null) {
                defaultHandler.uncaughtException(thread, throwable);
            }
        });
    }

    private synchronized void writeNativeCrashLog(Thread thread, Throwable throwable) {
        try {
            File logsDir = new File(getFilesDir(), "logs");
            if (!logsDir.exists()) {
                logsDir.mkdirs();
            }

            java.io.StringWriter sw = new java.io.StringWriter();
            java.io.PrintWriter pw = new java.io.PrintWriter(sw);
            throwable.printStackTrace(pw);
            String rawStackTrace = sw.toString();

            String timeStamp = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US).format(new java.util.Date());
            String threadName = thread != null ? thread.getName() : "unknown";
            String rawMessage = throwable.getMessage() != null ? throwable.getMessage() : throwable.getClass().getName();

            String cleanMessage = redactPii(rawMessage);
            String cleanStack = redactPii(rawStackTrace);

            StringBuilder sb = new StringBuilder();
            sb.append("[").append(timeStamp).append("] [ERROR] [NATIVE_UNCAUGHT] Thread: ")
              .append(threadName).append(" - ").append(cleanMessage).append("\n");
            sb.append("Stack: ").append(cleanStack).append("\n");
            sb.append("----------------------------------------\n");

            byte[] logBytes = sb.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8);

            // Read or determine active index
            File pointerFile = new File(logsDir, "active_log.idx");
            int activeIndex = 0;
            if (pointerFile.exists()) {
                try (java.io.BufferedReader br = new java.io.BufferedReader(new java.io.FileReader(pointerFile))) {
                    String line = br.readLine();
                    if (line != null) {
                        int parsed = Integer.parseInt(line.trim());
                        if (parsed >= 0 && parsed < LOG_FILES.length) {
                            activeIndex = parsed;
                        }
                    }
                } catch (Exception ignored) {}
            }

            File targetFile = new File(logsDir, LOG_FILES[activeIndex]);
            boolean shouldRotate = (targetFile.length() + logBytes.length) > MAX_FILE_SIZE;

            if (shouldRotate) {
                activeIndex = (activeIndex + 1) % LOG_FILES.length;
                targetFile = new File(logsDir, LOG_FILES[activeIndex]);
                // Overwrite rotated file
                try (java.io.FileOutputStream fos = new java.io.FileOutputStream(targetFile, false)) {
                    fos.write(logBytes);
                    fos.flush();
                    fos.getFD().sync();
                }
            } else {
                // Append
                try (java.io.FileOutputStream fos = new java.io.FileOutputStream(targetFile, true)) {
                    fos.write(logBytes);
                    fos.flush();
                    fos.getFD().sync();
                }
            }

            // Update pointer
            try (java.io.FileWriter fw = new java.io.FileWriter(pointerFile, false)) {
                fw.write(String.valueOf(activeIndex));
                fw.flush();
            }
        } catch (Throwable t) {
            t.printStackTrace();
        }
    }

    private static String redactPii(String input) {
        return com.spendsense.app.logic.StorageAndSecurityLogic.INSTANCE.redactPii(input);
    }
}
