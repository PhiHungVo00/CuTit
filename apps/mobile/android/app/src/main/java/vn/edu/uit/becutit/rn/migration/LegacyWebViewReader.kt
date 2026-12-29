package vn.edu.uit.becutit.rn.migration

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.webkit.RenderProcessGoneDetail
import android.webkit.ServiceWorkerClient
import android.webkit.ServiceWorkerController
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.ByteArrayInputStream

/** One offline, private WebView in the existing app profile. Never opens the old application. */
internal class LegacyWebViewReader(private val context: Context) {
    fun read(owner: String?, callback: (JSONObject?) -> Unit) {
        val main = Handler(Looper.getMainLooper())
        main.post {
            var view: WebView? = null
            var finished = false
            val began = SystemClock.elapsedRealtime()
            var started = false
            var workers: ServiceWorkerController? = null
            var previousWorkerBlock = false
            fun finish(payload: JSONObject?) {
                if (finished) return
                finished = true
                main.removeCallbacksAndMessages(null)
                runCatching { view?.stopLoading() }
                runCatching { view?.destroy() }
                view = null
                // RN has no custom service-worker client. We only install a blocking client during
                // boot, before any RN screen/SDK can create a WebView, and restore defaults here.
                runCatching { workers?.setServiceWorkerClient(null) }
                runCatching { workers?.serviceWorkerWebSettings?.blockNetworkLoads = previousWorkerBlock }
                callback(payload)
            }
            // Fixed codes only, never a key, value, owner or exception message: support must be able to
            // tell why an upgrade was held back.
            fun fail(code: String) {
                if (finished) return
                Log.w(TAG, "reader $code ms=${SystemClock.elapsedRealtime() - began}")
                finish(null)
            }
            fun blockedResponse() = WebResourceResponse(
                "text/plain", "UTF-8", 403, "Blocked", emptyMap(), ByteArrayInputStream(ByteArray(0)),
            )
            fun poll(web: WebView) {
                if (finished) return
                try {
                    web.evaluateJavascript("window.__cutitLegacyMigrationResult || null") { encoded ->
                        if (!finished) {
                            try {
                                if (encoded == "null") { main.postDelayed({ poll(web) }, 100) }
                                else {
                                    val raw = JSONTokener(encoded).nextValue() as? String
                                    if (raw == null || raw.length > LegacyMigrationPolicy.MAX_TOTAL_CHARS * 6) fail("result-size")
                                    else {
                                        val payload = JSONObject(raw)
                                        if (payload.opt("ok") != true) {
                                            val at = payload.optString("at").takeIf { CODE.matches(it) } ?: "unknown"
                                            Log.w(TAG, "reader page-$at ms=${SystemClock.elapsedRealtime() - began}")
                                        }
                                        finish(payload)
                                    }
                                }
                            } catch (_: Exception) { fail("result-json") }
                        }
                    }
                } catch (_: Exception) { fail("poll") }
            }
            main.postDelayed({ fail(if (started) "timeout-script" else "timeout-page") }, 15_000)
            try {
                val controller = ServiceWorkerController.getInstance()
                workers = controller
                val workerSettings = controller.serviceWorkerWebSettings
                previousWorkerBlock = workerSettings.blockNetworkLoads
                workerSettings.blockNetworkLoads = true
                controller.setServiceWorkerClient(object : ServiceWorkerClient() {
                    override fun shouldInterceptRequest(request: WebResourceRequest) = blockedResponse()
                })
                val web = WebView(context)
                view = web
                web.settings.apply {
                    javaScriptEnabled = true
                    domStorageEnabled = true
                    blockNetworkLoads = true
                    allowFileAccess = false
                    allowContentAccess = false
                    mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
                    javaScriptCanOpenWindowsAutomatically = false
                    setSupportMultipleWindows(false)
                }
                web.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
                    @Suppress("DEPRECATION")
                    override fun shouldOverrideUrlLoading(view: WebView, url: String) = true
                    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                        if (LegacyMigrationPolicy.ownDocument(request.isForMainFrame, request.url.scheme)) null else blockedResponse()
                    override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                        if (request.isForMainFrame) fail("page-error")
                    }
                    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                        fail("renderer-gone")
                        return true
                    }
                    override fun onPageFinished(view: WebView, url: String) {
                        if (finished || started) return
                        started = true
                        // The fixed document has no script or subresource. Verify its own marker
                        // and origin inside the isolated JS evaluation before touching any data.
                        try { view.evaluateJavascript(readScript(owner)) { if (!finished) poll(view) } }
                        catch (_: Exception) { fail("script") }
                    }
                }
                web.loadDataWithBaseURL(LegacyMigrationPolicy.BASE_URL, HTML, "text/html", "UTF-8", LegacyMigrationPolicy.BASE_URL)
            } catch (_: Exception) { fail("webview") }
        }
    }

    private fun readScript(owner: String?): String = """
        (function () {
          const origin = ${JSONObject.quote(LegacyMigrationPolicy.ORIGIN)};
          const owner = ${owner?.let { JSONObject.quote(it) } ?: "null"};
          const keys = ${JSONArray(LegacyMigrationPolicy.fixedKeys)};
          const deviceOnlyKeys = ${JSONArray(LegacyMigrationPolicy.deviceOnlyKeys.toList())};
          const draftPrefix = ${JSONObject.quote(LegacyMigrationPolicy.DRAFT_PREFIX)};
          const maxKeys = ${LegacyMigrationPolicy.MAX_KEYS};
          const maxValue = ${LegacyMigrationPolicy.MAX_VALUE_CHARS};
          const maxTotal = ${LegacyMigrationPolicy.MAX_TOTAL_CHARS};
          const output = (value) => { window.__cutitLegacyMigrationResult = JSON.stringify(value); };
          if (location.origin !== origin) { output({ok:false, at:'origin-' + location.protocol.replace(':','')}); return; }
          if (location.href !== ${JSONObject.quote(LegacyMigrationPolicy.BASE_URL)} ||
              !document.getElementById('cutit-legacy-migration-v1')) { output({ok:false, at:'document'}); return; }
          // Never create a database if absent; abort an attempted initial create. Readonly transactions
          // only. The generic/unknown-owner outbox is never loaded, only checked for retained rows.
          function readDatabase(name, stores, ownerKey) {
            return new Promise((resolve, reject) => {
              const request = indexedDB.open(name);
              let missing = false;
              request.onupgradeneeded = () => { missing = true; request.transaction.abort(); };
              request.onerror = () => missing ? resolve({pending:false, unowned:false}) : reject(Error('db-open'));
              request.onblocked = () => reject(Error('db-blocked'));
              request.onsuccess = () => {
                const db = request.result;
                if (db.version !== 1 || stores.some(store => !db.objectStoreNames.contains(store))) { db.close(); reject(Error('db-schema')); return; }
                try {
                  const tx = db.transaction(stores, 'readonly');
                  let total = 0, ownCount = 0, genericCount = 0;
                  tx.oncomplete = () => { db.close(); resolve({pending:ownCount > 0,
                    unowned: ownerKey === null ? total > 0 : genericCount > 0 || total > ownCount + genericCount}); };
                  tx.onabort = () => { db.close(); reject(Error('db-abort')); };
                  for (const store of stores) {
                    const count = tx.objectStore(store).count(); count.onsuccess = () => { total += count.result; };
                  }
                  if (ownerKey !== null) {
                    // The old outbox deletes the owner row when its last queued item is removed.
                    // Count only exact keys and total rows, never clone blobs or enumerate other owners.
                    const outbox = tx.objectStore('outbox');
                    const own = outbox.count(ownerKey); own.onsuccess = () => { ownCount = own.result; };
                    const generic = outbox.count('items'); generic.onsuccess = () => { genericCount = generic.result; };
                  }
                } catch (_) { db.close(); reject(Error('db-read')); }
              };
            });
          }
          (async function () {
            try {
              const values = Object.create(null);
              let total = 0, any = false, ownerSensitive = false, retainedUnownedDraftCount = 0;
              // Read key names only for an ownerless source; do not touch raw localStorage
              // values (including device-only preferences). Retained private categories
              // are presence/count flags, not imported records or identifying names.
              const present = new Set();
              for (let i = 0; i < localStorage.length; ++i) {
                const key = localStorage.key(i);
                if (key !== null && (keys.includes(key) || key === 'becutit.social.outbox' || key === 'becutit.feedback.draft')) present.add(key);
                // Stored lesson/test drafts survive owner switches and have no immutable owner.
                // Count namespace entries by name only, including malformed/expired entries.
                if (key && key.startsWith(draftPrefix)) ++retainedUnownedDraftCount;
              }
              function markKey(key) {
                any = true;
                if (!deviceOnlyKeys.includes(key)) ownerSensitive = true;
              }
              function readKey(key) {
                if (owner === null) {
                  if (present.has(key)) markKey(key);
                  return;
                }
                const raw = localStorage.getItem(key);
                if (raw === null) return;
                markKey(key);
                total += raw.length;
                if (raw.length > maxValue || total > maxTotal || Object.keys(values).length >= maxKeys) throw Error('limits');
                values[key] = raw;
              }
              keys.forEach(readKey);
              const generic = present.has('becutit.social.outbox');
              // Feedback draft has no owner field: only presence, no raw read/bridge content.
              const retainedFeedbackDraft = present.has('becutit.feedback.draft');
              const social = await readDatabase('becutit-social',['outbox'],owner === null ? null : 'items:' + owner);
              const chats = await readDatabase('becutit.chat',['conversations','messages'],null);
              output({ok:true, values, any, ownerSensitive, retainedSocialPending:social.pending,
                retainedUnownedSocial:generic || social.unowned, retainedChatHistory:chats.unowned,
                retainedFeedbackDraft, retainedUnownedDraftCount});
            } catch (err) { output({ok:false, at: err && err.name === 'Error' ? err.message : err && err.name}); }
          })();
        })(); true;
    """.trimIndent()

    private companion object {
        const val TAG = "CuTitLegacy"
        val CODE = Regex("^[A-Za-z-]{1,40}$")
        const val HTML = """<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; connect-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'"></head><body><div id="cutit-legacy-migration-v1"></div></body></html>"""
    }
}
