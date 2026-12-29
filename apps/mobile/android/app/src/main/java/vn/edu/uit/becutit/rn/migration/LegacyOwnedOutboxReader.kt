package vn.edu.uit.becutit.rn.migration

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Base64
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
import vn.edu.uit.becutit.rn.media.OutboxMediaPolicy
import vn.edu.uit.becutit.rn.media.OutboxMediaStore
import java.io.ByteArrayInputStream
import java.io.InputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/** Secondary offline reader after native old auth + sync owner proof. Exact IDB row only; no source writes. */
internal class LegacyOwnedOutboxReader(private val context: Context) {
    private data class Plan(val projected: JSONObject, val row: LegacyOutboxPolicy.Row)

    fun read(owner: String, expectedOwned: Boolean, expectedUnowned: Boolean, callback: (JSONObject?) -> Unit) {
        require(LegacyMigrationPolicy.validOwner(owner))
        val main = Handler(Looper.getMainLooper())
        val stopped = AtomicBoolean(false)
        main.post {
            var web: WebView? = null
            var workers: ServiceWorkerController? = null
            var oldWorkerBlock = false
            var started = false
            fun finish(value: JSONObject?) {
                if (!stopped.compareAndSet(false, true)) return
                main.removeCallbacksAndMessages(null)
                runCatching { web?.stopLoading() }; runCatching { web?.destroy() }
                runCatching { workers?.setServiceWorkerClient(null) }
                runCatching { workers?.serviceWorkerWebSettings?.blockNetworkLoads = oldWorkerBlock }
                callback(value)
            }
            fun blocked() = WebResourceResponse("text/plain", "UTF-8", 403, "Blocked", emptyMap(), ByteArrayInputStream(ByteArray(0)))
            fun poll(view: WebView) {
                if (stopped.get()) return
                try { view.evaluateJavascript("window.__cutitOwnedHeader || null") { encoded ->
                    if (!stopped.get()) {
                        if (encoded == "null") main.postDelayed({ poll(view) }, 50)
                        else {
                            try {
                                val raw = JSONTokener(encoded).nextValue() as? String ?: error("header")
                                check(raw.length <= 2_000_000)
                                val header = JSONObject(raw)
                                check(header.opt("ok") == true && header.opt("ownPresent") == expectedOwned)
                                val unownedLong = integer(header, "retainedUnownedCount")
                                val unknownLong = integer(header, "retainedUnknownCount")
                                check(unownedLong <= Int.MAX_VALUE && unknownLong <= LegacyOutboxPolicy.MAX_ROWS)
                                val unowned = unownedLong.toInt()
                                val unknown = unknownLong.toInt()
                                check(unowned >= 0 && unknown in 0..LegacyOutboxPolicy.MAX_ROWS && (unowned > 0) == expectedUnowned)
                                val values = header.getJSONArray("rows")
                                check(values.length() <= LegacyOutboxPolicy.MAX_ROWS)
                                val plans = (0 until values.length()).map { parse(values.getJSONObject(it)) }
                                if (unknown > 0 || !LegacyOutboxPolicy.validSet(plans.map { it.row })) {
                                    finish(envelope(owner, JSONArray(), maxOf(1, unknown), unowned)); return@evaluateJavascript
                                }
                                // File I/O and blocking per-chunk waits run off the main/UI thread.
                                Thread({
                                    try {
                                        val store = OutboxMediaStore(context.noBackupFilesDir)
                                        val rows = JSONArray()
                                        for (plan in plans) {
                                            check(!stopped.get())
                                            val row = plan.row
                                            val clean = JSONObject(plan.projected.toString()).apply { remove("blob") }
                                            row.blob?.let { blob ->
                                                val key = OutboxMediaPolicy.Key(owner, row.cid, row.clientMsgId)
                                                val ref = store.stage(key, blob.type, blob.size, blob.name) {
                                                    BlobChunkStream(main, view, stopped, blob.index, blob.size)
                                                }
                                                clean.put("mediaRef", JSONObject().put("ref", ref.ref).put("sha256", ref.sha256).put("size", ref.size).put("type", ref.type).put("name", ref.name))
                                            }
                                            rows.put(clean)
                                        }
                                        main.post { finish(envelope(owner, rows, 0, unowned)) }
                                    } catch (_: Exception) { main.post { finish(null) } }
                                }, "cutit-legacy-outbox-copy").apply { isDaemon = true; start() }
                            } catch (_: Exception) { finish(null) }
                        }
                    }
                } } catch (_: Exception) { finish(null) }
            }
            main.postDelayed({ finish(null) }, 300_000)
            try {
                val controller = ServiceWorkerController.getInstance()
                workers = controller
                oldWorkerBlock = controller.serviceWorkerWebSettings.blockNetworkLoads
                controller.serviceWorkerWebSettings.blockNetworkLoads = true
                controller.setServiceWorkerClient(object : ServiceWorkerClient() { override fun shouldInterceptRequest(request: WebResourceRequest) = blocked() })
                val view = WebView(context); web = view
                view.settings.apply {
                    javaScriptEnabled = true; domStorageEnabled = true; blockNetworkLoads = true
                    allowFileAccess = false; allowContentAccess = false
                    mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
                    javaScriptCanOpenWindowsAutomatically = false; setSupportMultipleWindows(false)
                }
                view.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
                    @Suppress("DEPRECATION") override fun shouldOverrideUrlLoading(view: WebView, url: String) = true
                    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                        if (LegacyMigrationPolicy.ownDocument(request.isForMainFrame, request.url.scheme)) null else blocked()
                    override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) { if (request.isForMainFrame) finish(null) }
                    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean { finish(null); return true }
                    override fun onPageFinished(view: WebView, url: String) {
                        if (started || stopped.get()) return
                        started = true
                        try { view.evaluateJavascript(headerScript(owner)) { if (!stopped.get()) poll(view) } }
                        catch (_: Exception) { finish(null) }
                    }
                }
                view.loadDataWithBaseURL(BASE_URL, HTML, "text/html", "UTF-8", BASE_URL)
            } catch (_: Exception) { finish(null) }
        }
    }

    private fun integer(input: JSONObject, key: String): Long {
        val number = input.get(key) as? Number ?: error("integer")
        val value = number.toDouble()
        check(value.isFinite() && value >= 0 && value <= LegacyOutboxPolicy.MAX_SAFE_INTEGER && value == value.toLong().toDouble())
        return value.toLong()
    }
    private fun optionalInt(input: JSONObject, key: String) = if (input.has(key)) integer(input, key) else null
    private fun string(input: JSONObject, key: String) = input.get(key) as? String ?: error("string")
    private fun optionalString(input: JSONObject, key: String) = if (input.has(key)) string(input, key) else null
    private fun exactKeys(input: JSONObject, allowed: Set<String>) { check(input.keys().asSequence().all { it in allowed }) }
    private fun parse(raw: JSONObject): Plan {
        exactKeys(raw, setOf("cid","clientMsgId","kind","body","status","error","attempts","createdAt","attachmentId","attachmentUploadedAt","meta","blob"))
        val meta = if (!raw.has("meta")) null else raw.getJSONObject("meta").let { v ->
            exactKeys(v,setOf("width","height","durationMs","waveform"))
            val waveform = if (!v.has("waveform")) null else v.getJSONArray("waveform").let { points ->
                check(points.length() <= 64)
                (0 until points.length()).map { i -> val n = points.get(i) as? Number ?: error("waveform"); val x=n.toDouble(); check(x in 0.0..255.0 && x == x.toLong().toDouble()); x.toLong() }
            }
            LegacyOutboxPolicy.MediaMeta(optionalInt(v,"width"),optionalInt(v,"height"),optionalInt(v,"durationMs"),waveform)
        }
        val blob = if (!raw.has("blob")) null else raw.getJSONObject("blob").let { v ->
            exactKeys(v,setOf("index","type","size","name"))
            val i=integer(v,"index");check(i < LegacyOutboxPolicy.MAX_ROWS)
            LegacyOutboxPolicy.BlobMeta(i.toInt(),string(v,"type"),integer(v,"size"),string(v,"name"))
        }
        return Plan(raw, LegacyOutboxPolicy.Row(string(raw,"cid"),string(raw,"clientMsgId"),string(raw,"kind"),optionalString(raw,"body"),string(raw,"status"),optionalString(raw,"error"),integer(raw,"attempts"),integer(raw,"createdAt"),optionalString(raw,"attachmentId"),optionalInt(raw,"attachmentUploadedAt"),meta,blob))
    }
    private fun envelope(owner: String, rows: JSONArray, unknown: Int, unowned: Int) = JSONObject()
        .put("version",1).put("ownerId",owner).put("storeKey","items:$owner").put("rows",rows)
        .put("retainedUnknownCount",unknown).put("retainedUnownedCount",unowned)

    private class BlobChunkStream(private val main: Handler, private val web: WebView, private val stopped: AtomicBoolean, private val index: Int, private val size: Long) : InputStream() {
        private var sent = 0L
        private var chunk = ByteArray(0)
        private var pos = 0
        override fun read(): Int { val one=ByteArray(1); return if (read(one,0,1)<0) -1 else one[0].toInt() and 0xff }
        override fun read(b: ByteArray, off: Int, len: Int): Int {
            if (len == 0) return 0
            check(!stopped.get())
            if (pos == chunk.size) {
                if (sent == size) return -1
                val count=minOf(LegacyOutboxPolicy.CHUNK_BYTES.toLong(),size-sent).toInt()
                chunk=request(sent,count);pos=0;sent+=chunk.size
            }
            val n=minOf(len,chunk.size-pos);chunk.copyInto(b,off,pos,pos+n);pos+=n;return n
        }
        override fun close() { chunk.fill(0); chunk=ByteArray(0); pos=0 }
        private fun request(offset: Long, count: Int): ByteArray {
            val latch=CountDownLatch(1);val bytes=AtomicReference<ByteArray?>(null)
            val finished=AtomicBoolean(false)
            fun done(data: ByteArray?) { if (finished.compareAndSet(false,true)) { bytes.set(data);latch.countDown() } }
            fun poll() {
                if (finished.get() || stopped.get()) { done(null);return }
                try { web.evaluateJavascript("window.__cutitOwnedChunk || null") { response ->
                    if (!finished.get()) {
                        if (response=="null") main.postDelayed({ poll() },20)
                        else try {
                            val raw=JSONTokener(response).nextValue() as? String ?: error("chunk")
                            check(raw.length<=count*2+200)
                            val obj=JSONObject(raw);check(obj.opt("ok")==true && obj.getInt("index")==index && obj.getLong("offset")==offset)
                            val str=obj.getString("data");check(str.length<=((count+2)/3)*4)
                            val data=Base64.decode(str,Base64.NO_WRAP);check(data.size==count);done(data)
                        } catch (_:Exception){done(null)}
                    }
                } } catch (_:Exception){done(null)}
            }
            main.post {
                if(stopped.get()){done(null);return@post}
                try { web.evaluateJavascript("window.__cutitTakeOwnedChunk($index,$offset,$count);true;") { poll() } }
                catch (_:Exception){done(null)}
            }
            if(!latch.await(15,TimeUnit.SECONDS)){done(null);error("chunk unavailable")}
            return checkNotNull(bytes.get())
        }
    }

    private fun headerScript(owner: String): String = """
        (function(){
          const owner=${JSONObject.quote(owner)}, key='items:'+owner, chunks=[];
          const finish=(v)=>{window.__cutitOwnedHeader=JSON.stringify(v)};
          if(location.origin!=='https://localhost'||location.href!==${JSONObject.quote(BASE_URL)}||!document.getElementById('cutit-legacy-owned-outbox-v1')){finish({ok:false});return;}
          let sync;try{sync=JSON.parse(localStorage.getItem('becutit.sync'));}catch(_){finish({ok:false});return;}
          if(!sync||sync.owner!==owner||(sync.replacePending!==undefined&&sync.replacePending!==false)||sync.mergeFrom!=null||(sync.signOutPending!==undefined&&sync.signOutPending!==false)){finish({ok:false});return;}
          const fields=new Set(['cid','clientMsgId','kind','body','status','error','attempts','createdAt','attachmentId','attachmentUploadedAt','meta','blob','unsaved']);
          const allowedMeta=new Set(['width','height','durationMs','waveform']);
          const strings=['cid','clientMsgId','kind','body','status','error','attachmentId'];
          const numbers=['attempts','createdAt','attachmentUploadedAt'];
          function project(item){
            if(!item||typeof item!=='object'||Array.isArray(item)||Object.keys(item).some(k=>!fields.has(k))||item.unsaved===true)throw Error('unknown');
            const row=Object.create(null);
            for(const k of strings){if(item[k]!==undefined){if(typeof item[k]!=='string'||item[k].length>(k==='body'?4000:200))throw Error('string');row[k]=item[k];}}
            for(const k of numbers){if(item[k]!==undefined){if(!Number.isSafeInteger(item[k])||item[k]<0)throw Error('number');row[k]=item[k];}}
            if(item.meta!==undefined){const m=item.meta;if(!m||typeof m!=='object'||Array.isArray(m)||Object.keys(m).some(k=>!allowedMeta.has(k)))throw Error('meta');
              const meta=Object.create(null);for(const k of ['width','height','durationMs'])if(m[k]!==undefined){if(!Number.isSafeInteger(m[k]))throw Error('meta');meta[k]=m[k];}
              if(m.waveform!==undefined){if(!Array.isArray(m.waveform)||m.waveform.length>64||m.waveform.some(v=>!Number.isSafeInteger(v)))throw Error('waveform');meta.waveform=m.waveform.slice();}row.meta=meta;
            }
            if(item.blob!==undefined){const blob=item.blob;if(!(blob instanceof Blob)||!Number.isSafeInteger(blob.size)||blob.size<1||blob.size>3*1024*1024||typeof blob.type!=='string'||blob.type.length>100)throw Error('blob');
              const name=typeof blob.name==='string'?blob.name.slice(0,120):'';row.blob={index:chunks.length,size:blob.size,type:blob.type,name};chunks.push(blob);
            }
            return row;
          }
          window.__cutitTakeOwnedChunk=function(index,offset,count){
            window.__cutitOwnedChunk=null;
            (async()=>{try{const blob=chunks[index];if(!blob||!Number.isSafeInteger(offset)||!Number.isSafeInteger(count)||offset<0||count<1||count>${LegacyOutboxPolicy.CHUNK_BYTES}||offset+count>blob.size)throw Error('chunk');
              const bytes=new Uint8Array(await blob.slice(offset,offset+count).arrayBuffer());if(bytes.length!==count)throw Error('length');let text='';for(let i=0;i<bytes.length;i++)text+=String.fromCharCode(bytes[i]);
              window.__cutitOwnedChunk=JSON.stringify({ok:true,index,offset,data:btoa(text)});
            }catch(_){window.__cutitOwnedChunk=JSON.stringify({ok:false});}})();
          };
          try{
            const fallback=localStorage.getItem('becutit.social.outbox')!==null?1:0;
            const open=indexedDB.open('becutit-social');let missing=false;
            open.onupgradeneeded=()=>{missing=true;open.transaction.abort();};
            open.onerror=()=>missing?finish({ok:true,ownPresent:false,retainedUnownedCount:fallback,retainedUnknownCount:0,rows:[]}):finish({ok:false});
            open.onblocked=()=>finish({ok:false});
            open.onsuccess=()=>{const db=open.result;if(db.version!==1||!db.objectStoreNames.contains('outbox')){db.close();finish({ok:false});return;}
              try{const tx=db.transaction('outbox','readonly');const store=tx.objectStore('outbox');let total=0,own=0,items=null;
                const all=store.count();all.onsuccess=()=>{total=all.result;};const present=store.count(key);present.onsuccess=()=>{own=present.result;};
                // Only this original verified owner's exact legacy array, never generic or foreign rows.
                const get=store.get(key);get.onsuccess=()=>{items=get.result;};
                tx.onabort=()=>{db.close();finish({ok:false});};
                tx.oncomplete=()=>{db.close();const retainedUnownedCount=Math.max(0,total-own)+fallback;let unknown=0,rows=[];
                  if(own>0){if(!Array.isArray(items)||items.length>${LegacyOutboxPolicy.MAX_ROWS})unknown=1;
                    else for(const item of items){try{rows.push(project(item));}catch(_){unknown++;}}
                  }
                  finish({ok:true,ownPresent:own>0,retainedUnownedCount,retainedUnknownCount:unknown,rows});
                };
              }catch(_){db.close();finish({ok:false});}
            };
          }catch(_){finish({ok:false});}
        })();true;
    """.trimIndent()

    private companion object {
        const val BASE_URL = "https://localhost/__cutit_legacy_owned_outbox_v1__/"
        const val HTML = """<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; connect-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'"></head><body><div id="cutit-legacy-owned-outbox-v1"></div></body></html>"""
    }
}
