package vn.edu.uit.becutit.rn.migration

import android.content.Context
import android.content.SharedPreferences
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.view.accessibility.AccessibilityNodeInfo
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import java.io.ByteArrayInputStream
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.facebook.react.ReactApplication
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Callback
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.PromiseImpl
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import org.asyncstorage.AsyncStorageModule
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import vn.edu.uit.becutit.rn.BuildConfig
import vn.edu.uit.becutit.rn.MainActivity
import vn.edu.uit.becutit.rn.auth.SecureStorageModule
import vn.edu.uit.becutit.rn.media.OutboxMediaModule
import java.io.File
import java.net.URI
import java.security.MessageDigest
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/** Runs only on a disposable, explicitly fixture-signed package after a real Capacitor install -r. */
@RunWith(AndroidJUnit4::class)
class LegacyUpgradeFixtureTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val target = instrumentation.targetContext
    private val journal = target.getSharedPreferences("cutit_legacy_migration_v1", Context.MODE_PRIVATE)
    // First used after the real MainActivity reaches the migrated marker or blocked UI.
    // Retain its actual bridgeless context for native readback after ActivityScenario closes.
    private val react: ReactApplicationContext by lazy {
        val context = checkNotNull((target.applicationContext as ReactApplication).reactHost?.currentReactContext as? ReactApplicationContext) {
            "Actual RN application context unavailable after bootstrap"
        }
        check(context.hasActiveReactInstance()) { "Actual RN instance is not active after bootstrap" }
        context
    }
    private val secure by lazy { SecureStorageModule(react) }
    private var verifiedMediaRef: JSONObject? = null

    private fun checkFixture() {
        assertTrue("Only isolated release fixture", BuildConfig.MIGRATION_FIXTURE && !BuildConfig.DEBUG && BuildConfig.APPLICATION_ID == FIXTURE && target.packageName == FIXTURE)
        assertTrue("Synthetic offline Gateway only", BuildConfig.GATEWAY_URL == "https://fixture.invalid")
        assertEquals(1, android.provider.Settings.Global.getInt(target.contentResolver, android.provider.Settings.Global.AIRPLANE_MODE_ON, 0))
    }

    private fun awaitNative(call: (Promise) -> Unit): Any? {
        val latch = CountDownLatch(1)
        val result = AtomicReference<Any?>(null)
        val rejected = AtomicBoolean(false)
        call(PromiseImpl(Callback { values -> result.set(values.firstOrNull()); latch.countDown() }, Callback { rejected.set(true); latch.countDown() }))
        assertTrue("Native call timed out", latch.await(35, TimeUnit.SECONDS))
        assertFalse("Native call rejected", rejected.get())
        return result.get()
    }

    private fun assertNativeRejected(call: (Promise) -> Unit) {
        val latch = CountDownLatch(1); val rejected = AtomicBoolean(false)
        call(PromiseImpl(Callback { latch.countDown() }, Callback { rejected.set(true); latch.countDown() }))
        assertTrue("Managed proof rejection timed out", latch.await(35, TimeUnit.SECONDS))
        assertTrue("Current different owner must not resolve original managed attachment", rejected.get())
    }

    private fun expectedMedia(): Pair<String, Long> {
        val raw = checkNotNull(target.getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE).getString("cutit.fixture.expectedMediaSha", null))
        val parts = raw.split(':'); check(parts.size == 2 && Regex("^[a-f0-9]{64}$").matches(parts[0]))
        val size = parts[1].toLong(); check(size > 131072 && size <= 2L*1024*1024)
        return parts[0] to size
    }

    private fun readStorage(): Map<String, String?> {
        val keys = Arguments.createArray().apply { pushString(LEARNING); pushString(SYNC); pushString(DEVICE); pushString(CHAT); pushString(ARCHIVE); pushString(SOCIAL); pushString(OTHER_ARCHIVE); pushString(JS_JOURNAL) }
        val rows = awaitNative { AsyncStorageModule(react).legacy_multiGet(keys, it) } as? ReadableArray ?: error("RN storage unavailable")
        val values = mutableMapOf<String, String?>()
        for (i in 0 until rows.size()) {
            val row = checkNotNull(rows.getArray(i)); val key = checkNotNull(row.getString(0))
            values[key] = if (row.isNull(1)) null else row.getString(1)
        }
        return values
    }

    private fun assertLegacyAuthRetained() {
        val raw = target.getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE).getString("becutit.auth", null)
        assertTrue("Actual Capacitor Preferences source retained", raw != null)
        val auth = JSONObject(checkNotNull(raw))
        // No token/value is printed, including in failed assertions.
        assertTrue("Legacy synthetic owner and refresh retained", auth.optString("userId") == OWNER && auth.optString("refreshToken") == TOKEN)
    }

    private fun assertSecureOwner() {
        val raw = awaitNative { secure.get("becutit.auth", it) } as? String
        assertTrue("Encrypted session readable through actual secure storage", raw != null)
        val auth = JSONObject(checkNotNull(raw))
        assertTrue("Same legacy synthetic session", auth.optString("userId") == OWNER && auth.optString("refreshToken") == TOKEN)
        val stored = target.getSharedPreferences("cutit_secure_storage", Context.MODE_PRIVATE).getString("becutit.auth", null)
        assertTrue("Encrypted at rest, not plaintext", stored != null && !stored.contains(TOKEN) && !stored.contains(OWNER))
    }

    private fun sourceSnapshot(owner: String? = OWNER): JSONObject {
        val latch = CountDownLatch(1)
        val value = AtomicReference<JSONObject?>(null)
        LegacyWebViewReader(target).read(owner) { value.set(it); latch.countDown() }
        assertTrue("Real WebView source read timed out", latch.await(35, TimeUnit.SECONDS))
        val snapshot = checkNotNull(value.get()) { "Legacy source inaccessible after actual upgrade" }
        assertTrue("Real original WebView origin marker and readonly stores", snapshot.opt("ok") == true)
        return snapshot
    }

    /** Fixture-only boolean equality of exact synthetic unowned source bytes, not a product data export. */
    private fun retainedFixtureBytesUnchanged(social: Boolean = false, draftsOnly: Boolean = false, richExpected: JSONObject? = null) {
        val expected = if (social) expectedMedia() else null
        val main = Handler(Looper.getMainLooper())
        val latch = CountDownLatch(1)
        val passed = AtomicBoolean(false)
        main.post {
            var web: WebView? = null
            var stopped = false
            fun finish(ok: Boolean) {
                if (stopped) return
                stopped = true
                main.removeCallbacksAndMessages(null)
                runCatching { web?.destroy() }
                passed.set(ok); latch.countDown()
            }
            fun poll(view: WebView) {
                if (stopped) return
                view.evaluateJavascript("window.__retainedFixtureEquality === undefined ? null : window.__retainedFixtureEquality") { value ->
                    if (value == "null") main.postDelayed({ poll(view) }, 100) else finish(value == "true")
                }
            }
            main.postDelayed({ finish(false) }, 15_000)
            try {
                val view = WebView(target)
                web = view
                view.settings.apply { javaScriptEnabled = true; domStorageEnabled = true; blockNetworkLoads = true; allowFileAccess = false; allowContentAccess = false }
                view.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
                    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                        if (request.isForMainFrame && request.url.scheme == "data") null else WebResourceResponse("text/plain", "UTF-8", 403, "Blocked", emptyMap(), ByteArrayInputStream(ByteArray(0)))
                    override fun onPageFinished(view: WebView, url: String) {
                        val draftEquality = """
                            localStorage.getItem('cutit:phien-do:v1:bai:u0al1')===${JSONObject.quote(LESSON_DRAFT)} &&
                            localStorage.getItem('cutit:phien-do:v1:kiem-tra:u1')===${JSONObject.quote(TEST_DRAFT)}
                        """.trimIndent()
                        val verify = if (richExpected != null) """
                            (function(){
                              if(location.origin !== 'https://localhost'||!document.getElementById('fixture-retained-equality')){window.__retainedFixtureEquality=false;return;}
                              const fixture=JSON.parse(${JSONObject.quote(richExpected.toString())});
                              const local=Object.entries(fixture.values).every(([key,value])=>localStorage.getItem(key)===value);
                              if(!fixture.chat){window.__retainedFixtureEquality=local;return;}
                              const open=indexedDB.open('becutit.chat',1);open.onupgradeneeded=()=>open.transaction.abort();
                              open.onerror=()=>{window.__retainedFixtureEquality=false;};
                              open.onsuccess=()=>{const db=open.result;const tx=db.transaction(['conversations','messages'],'readonly');const data={};
                                for(const name of ['conversations','messages']){const req=tx.objectStore(name).getAll();req.onsuccess=()=>{data[name]=req.result;};}
                                tx.oncomplete=()=>{db.close();window.__retainedFixtureEquality=local&&['conversations','messages'].every(name=>JSON.stringify(data[name])===JSON.stringify(fixture.chat[name]));};
                                tx.onabort=()=>{db.close();window.__retainedFixtureEquality=false;};
                              };
                            })(); true;
                        """.trimIndent() else if (social && expected != null) """
                            (function(){
                              if(location.origin!=='https://localhost'||!document.getElementById('fixture-retained-equality')){window.__retainedFixtureEquality=false;return;}
                              const open=indexedDB.open('becutit-social',1);open.onupgradeneeded=()=>open.transaction.abort();open.onerror=()=>{window.__retainedFixtureEquality=false;};
                              open.onsuccess=()=>{const db=open.result;const tx=db.transaction('outbox','readonly');const req=tx.objectStore('outbox').get('items:$OWNER');let rows=null;
                                req.onsuccess=()=>{rows=req.result;};tx.oncomplete=()=>{db.close();(async()=>{try{const image=rows.find(r=>r.clientMsgId==='$MEDIA_ID'),text=rows.find(r=>r.clientMsgId==='$TEXT_ID');
                                  if(rows.length!==2||image?.status!=='pending'||text?.status!=='pending'||text.body!=='synthetic owned pending text'||!image.blob||image.blob.size!==${expected.second})throw Error('source');
                                  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await image.blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');window.__retainedFixtureEquality=hash==='${expected.first}';
                                }catch(_){window.__retainedFixtureEquality=false;}})();};tx.onabort=()=>{db.close();window.__retainedFixtureEquality=false;};};
                            })();true;
                        """.trimIndent() else if (draftsOnly) """
                            (function(){
                              if(location.origin !== 'https://localhost'||!document.getElementById('fixture-retained-equality')){window.__retainedFixtureEquality=false;return;}
                              window.__retainedFixtureEquality = ($draftEquality);
                            })(); true;
                        """.trimIndent() else """
                            (function(){
                              if(location.origin !== 'https://localhost'||!document.getElementById('fixture-retained-equality')){window.__retainedFixtureEquality=false;return;}
                              const draft = ($draftEquality) && localStorage.getItem('becutit.feedback.draft') === JSON.stringify({kind:'idea',body:'synthetic retained feedback only'});
                              const open = indexedDB.open('becutit.chat',1);
                              open.onupgradeneeded=()=>open.transaction.abort();
                              open.onerror=()=>{window.__retainedFixtureEquality=false;};
                              open.onsuccess=()=>{const db=open.result;const tx=db.transaction('messages','readonly');const req=tx.objectStore('messages').get('synthetic-orphan');
                                let same=false;req.onsuccess=()=>{same=JSON.stringify(req.result)===JSON.stringify({id:'synthetic-orphan',conversationId:'old',role:'user',kind:'text',text:'synthetic retained only',at:'2026-12-28T00:01:00.000Z',status:'sent'});};
                                tx.oncomplete=()=>{db.close();window.__retainedFixtureEquality=draft&&same;};tx.onabort=()=>{db.close();window.__retainedFixtureEquality=false;};
                              };
                            })(); true;
                        """.trimIndent()
                        view.evaluateJavascript(verify) { poll(view) }
                    }
                }
                view.loadDataWithBaseURL("https://localhost/__fixture_retained_equality__/", "<!doctype html><html><body><div id='fixture-retained-equality'></div></body></html>", "text/html", "UTF-8", null)
            } catch (_: Exception) { finish(false) }
        }
        assertTrue("Retained fixture equality timed out", latch.await(20, TimeUnit.SECONDS))
        assertTrue(if (richExpected != null) "Exact synthetic rich source values and complete chat DB unchanged" else if (social) "Exact source owned pending text/Blob unchanged" else
            if (draftsOnly) "Exact original A draft bytes unchanged" else "Exact source unowned cache, feedback and A draft bytes unchanged", passed.get())
    }

    private fun awaitCondition(message: String, timeoutMs: Long = 90_000, predicate: () -> Boolean) {
        val until = SystemClock.elapsedRealtime() + timeoutMs
        while (SystemClock.elapsedRealtime() < until) {
            if (predicate()) return
            SystemClock.sleep(100)
        }
        error(message)
    }

    private fun findLabel(node: AccessibilityNodeInfo?, label: String): AccessibilityNodeInfo? {
        if (node == null) return null
        if (node.contentDescription?.toString() == label || node.text?.toString() == label || node.viewIdResourceName?.endsWith(label) == true) return node
        for (i in 0 until node.childCount) findLabel(node.getChild(i), label)?.let { return it }
        return null
    }
    private fun containsLabel(node: AccessibilityNodeInfo?, label: String) = findLabel(node, label) != null

    private fun ids(sync: JSONObject): Set<String> {
        val outbox = sync.getJSONArray("outbox")
        val items = (0 until outbox.length()).map { outbox.getJSONObject(it) }
        // Only the *actual* existing legacy events, never newly minted duplicate XP/attempt events.
        val relevant = items.filter { it.optString("type") in setOf("xp.add", "attempt.add") }
        assertEquals(2, relevant.size)
        return relevant.map { it.getString("clientEventId") }.toSet()
    }

    private fun assertMapped(match: Boolean) {
        val data = readStorage()
        val syncRaw = data[SYNC]
        assertTrue("RN sync record committed", syncRaw != null)
        val sync = JSONObject(checkNotNull(syncRaw))
        assertTrue("RN same-owner sync fence", sync.optString("owner") == OWNER)
        if (match) {
            val learner = JSONObject(checkNotNull(data[LEARNING]) { "Actual RN learner data missing" })
            assertEquals(25, learner.getJSONObject("xpByDay").getInt(DAY))
            assertTrue("Real study time retained", learner.getJSONObject("studySecondsByDay").getInt(DAY) >= 600)
            assertEquals(1, learner.getJSONArray("attempts").length())
            val card = learner.getJSONObject("srs").getJSONObject("fixture-word")
            assertTrue("Actual source SRS retained", card.optString("front") == "xin chào" && card.optString("back") == "hello")
            assertEquals(EXPECTED_IDS, ids(sync))
        } else {
            assertTrue("Auth-only only pulls actual server state", sync.optBoolean("replacePending"))
            assertEquals(0, sync.getJSONArray("outbox").length())
            val learner = data[LEARNING]?.let(::JSONObject)
            assertTrue("No invented auth-only progress", learner == null || ((learner.optJSONObject("xpByDay")?.length() ?: 0) == 0 && (learner.optJSONArray("attempts")?.length() ?: 0) == 0))
        }
        val device = JSONObject(checkNotNull(data[DEVICE]) { "Actual device settings missing" })
        assertTrue("Device-only setting retained; no consent invented", !device.optBoolean("sfx", true) && !device.optBoolean("voiceConsent") && !device.optBoolean("cameraConsent"))
    }

    private fun assertSocialMapped(supported: Boolean) {
        val raw = readStorage()[SOCIAL]
        if (!supported) {
            assertTrue("Foreign/unowned queue not imported", raw == null || JSONObject(raw).getJSONArray("items").length() == 0)
            return
        }
        val snapshot = JSONObject(checkNotNull(raw) { "Actual RN durable outbox missing" })
        assertTrue("Actual durable queue owner and version", snapshot.getInt("version") == 1 && snapshot.getString("ownerId") == OWNER)
        val items = snapshot.getJSONArray("items"); assertEquals(2, items.length())
        val rows = (0 until items.length()).map { items.getJSONObject(it) }
        assertTrue("Imported rows require explicit user review, no auto send", rows.all { it.optBoolean("requiresConfirmation") && it.optString("status") == "failed" && it.optString("legacyStatus") == "pending" })
        val text = rows.single { it.optString("clientMsgId") == TEXT_ID }
        assertTrue("Exact original pending text", text.optString("body") == "synthetic owned pending text" && text.optString("kind") == "text")
        val image = rows.single { it.optString("clientMsgId") == MEDIA_ID }
        val ref = image.getJSONObject("mediaRef"); verifiedMediaRef = ref
        val expected = expectedMedia()
        assertTrue("Real migrated multi-chunk PNG size/checksum", ref.getString("sha256") == expected.first && ref.getLong("size") == expected.second && ref.getString("type") == "image/png")
        val resolved = awaitNative { OutboxMediaModule(react).resolveOutboxMedia(OWNER, SOCIAL_CID, MEDIA_ID, ref.getString("ref"), ref.getString("sha256"), ref.getDouble("size"), ref.getString("type"), it) } as ReadableMap
        val file = File(URI(checkNotNull(resolved.getString("uri")))).canonicalFile
        assertTrue("Managed bytes in app-private noBackup dir", file.path.startsWith(target.noBackupFilesDir.canonicalPath + File.separator) && file.length() == expected.second)
        val digest = MessageDigest.getInstance("SHA-256"); file.inputStream().use { val b=ByteArray(8192); while(true){ val n=it.read(b); if(n<0)break; digest.update(b,0,n) } }
        val sha = digest.digest().joinToString("") { "%02x".format(it.toInt() and 0xff) }
        assertTrue("Actual managed file bytes equal source hash", sha == expected.first)
    }

    /** New focused scenarios. No changes to the original nine AVD proof branches. */
    private fun additionalLegacyScenario(scenario: String) {
        val fixturePrefs = target.getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE)
        val expected = JSONObject(checkNotNull(fixturePrefs.getString("cutit.fixture.richExpected", null)))
        val values = expected.getJSONObject("values")
        val ownerless = scenario != "rich-owner"
        if (ownerless) assertTrue("Synthetic old auth genuinely absent", fixturePrefs.getString("becutit.auth", null) == null)
        else assertLegacyAuthRetained()
        ActivityScenario.launch(MainActivity::class.java).use {
            if (scenario == "ownerless-device") {
                // Regression expectation: device-local keys alone do not belong to an invented learner.
                // Existing code reaches the blocked label, making this case fail until separately fixed.
                awaitCondition("Device-only gate never resolved") {
                    val root=instrumentation.uiAutomation.rootInActiveWindow
                    containsLabel(root, "legacy-migration-blocked") || containsLabel(root, "legacy-migration-retained") ||
                        containsLabel(root, "tab-learn") || containsLabel(root, "Học")
                }
                assertFalse("Ownerless device-only legacy settings must not block App entry", containsLabel(instrumentation.uiAutomation.rootInActiveWindow,"legacy-migration-blocked"))
                if (containsLabel(instrumentation.uiAutomation.rootInActiveWindow, "legacy-migration-retained")) {
                    val btn = checkNotNull(findLabel(instrumentation.uiAutomation.rootInActiveWindow,"legacy-migration-retained-dismiss"))
                    assertTrue("Actual retention confirmation",btn.performAction(AccessibilityNodeInfo.ACTION_CLICK))
                }
                awaitCondition("Actual learner app opened without invented legacy owner") {
                    containsLabel(instrumentation.uiAutomation.rootInActiveWindow,"tab-learn") || containsLabel(instrumentation.uiAutomation.rootInActiveWindow,"Học")
                }
                assertTrue("No invented legacy credential", awaitNative { secure.get("becutit.auth",it) } == null)
                val rn=readStorage()
                assertTrue("No legacy owner/learning/history attached", rn[ARCHIVE]==null && rn[OTHER_ARCHIVE]==null && rn[CHAT]==null && journal.getString("owner",null)==null)
                val sr=rn[SYNC]?.let(::JSONObject)
                assertTrue("No imported legacy owner",sr==null || sr.isNull("owner"))
            } else if (scenario in setOf("ownerless-private","ownerless-draft")) {
                // Baseline fail-closed privacy invariant; a future ownerless recovery UI must not weaken this proof.
                awaitCondition("Unknown private source gate never resolved") {
                    val root=instrumentation.uiAutomation.rootInActiveWindow
                    containsLabel(root,"legacy-migration-blocked")||containsLabel(root,"legacy-migration-retained")||
                        containsLabel(root,"tab-learn")||containsLabel(root,"Học")
                }
                assertTrue("Unowned private source must not silently proceed",containsLabel(instrumentation.uiAutomation.rootInActiveWindow,"legacy-migration-blocked"))
                assertTrue("No invented owner journal", !journal.contains("status"))
                assertTrue("No imported private RN records",readStorage().values.all { it==null })
                assertTrue("No invented credential",awaitNative { secure.get("becutit.auth",it) }==null)
            } else {
                awaitCondition("Rich owner native journal not complete"){journal.getString("status",null)=="complete"}
                assertSecureOwner()
                val rn=readStorage()
                val learning=JSONObject(checkNotNull(rn[LEARNING]))
                val oldProgress=JSONObject(values.getString("becutit.progress")).getJSONObject("state")
                val oldSync=JSONObject(values.getString("becutit.sync"))
                val sync=JSONObject(checkNotNull(rn[SYNC]))
                assertEquals(73,learning.getJSONObject("xpByDay").getInt(DAY))
                assertEquals(2,learning.getInt("lessonsDone"))
                assertEquals(2,learning.getJSONObject("lessons").getJSONObject("u0al1").getInt("times"))
                assertEquals(1.0,learning.getJSONObject("lessons").getJSONObject("u0al1").getDouble("best"),0.0)
                assertEquals(oldProgress.getJSONObject("testedOut").getString("u1"),learning.getJSONObject("testedOut").getString("u1"))
                assertEquals(2,learning.getJSONObject("lessonsByDay").getInt(DAY))
                for(key in listOf("lessonQuestDay","reviewedQuestDay","advancedQuestDay"))assertEquals(DAY,learning.getString(key))
                assertEquals(175,learning.getJSONObject("toneStats").getJSONObject("huyen").getInt("sum"))
                assertEquals(960,learning.getJSONObject("studySecondsByDay").getInt(DAY))
                val device=JSONObject(checkNotNull(rn[DEVICE]))
                assertEquals(15,device.getInt("dailyGoal"))
                assertEquals(1165,device.getInt("studyReminder"))
                assertFalse("No fabricated consent",device.optBoolean("voiceConsent")||device.optBoolean("cameraConsent"))
                val ids={ rec: JSONObject -> rec.getJSONArray("outbox").let { a -> (0 until a.length()).map{a.getJSONObject(it).getString("clientEventId")} } }
                assertEquals(12,ids(oldSync).distinct().size)
                assertTrue("All actual old queue UUIDs retained in order",ids(oldSync)==ids(sync))
                assertEquals(OWNER,sync.getString("owner"))
                assertTrue("No unowned history or old draft attached",learning.getJSONObject("drafts").length()==0 && (rn[CHAT]==null || rn[CHAT]=="[]"))
                assertTrue("No old private draft/chat/body copied",rn.values.filterNotNull().none{
                    it.contains("synthetic rich retained old chat") || it.contains("synthetic rich retained feedback only") || it.contains("cutit:phien-do:v1:")
                })
                val meta=JSONObject(checkNotNull(rn[JS_JOURNAL])).getJSONObject("unownedRetained")
                assertTrue(meta.getBoolean("chat")&&meta.getBoolean("feedback"))
                assertEquals(2,meta.getInt("draftCount"))
                awaitCondition("Honest retained note for rich owner"){containsLabel(instrumentation.uiAutomation.rootInActiveWindow,"legacy-migration-retained")}
                val btn=checkNotNull(findLabel(instrumentation.uiAutomation.rootInActiveWindow,"legacy-migration-retained-dismiss"))
                assertTrue("Continue from retention note",btn.performAction(AccessibilityNodeInfo.ACTION_CLICK))
                awaitCondition("Actual learner app opened after rich migration"){containsLabel(instrumentation.uiAutomation.rootInActiveWindow,"tab-learn")||containsLabel(instrumentation.uiAutomation.rootInActiveWindow,"Học")}
            }
        }
        // Existing private source is preserved byte-for-byte; test-only equality crosses bridge as boolean.
        retainedFixtureBytesUnchanged(richExpected=expected)
        if(ownerless){
            val snapshot=sourceSnapshot(null)
            if(scenario=="ownerless-draft")assertEquals(2,snapshot.getInt("retainedUnownedDraftCount"))
            else assertTrue("Ownerless reader saw a retained source",snapshot.getBoolean("any"))
            assertTrue("Ownerless native bridge returns no raw values",snapshot.getJSONObject("values").length()==0)
            assertTrue("Original auth still absent",fixturePrefs.getString("becutit.auth",null)==null)
        }else{
            val snapshot=sourceSnapshot()
            assertEquals(2,snapshot.getInt("retainedUnownedDraftCount"))
            assertTrue("Unowned chat/feedback only presence",snapshot.getBoolean("retainedChatHistory")&&snapshot.getBoolean("retainedFeedbackDraft"))
            assertLegacyAuthRetained()
        }
    }

    @Test fun actualLegacyUpgrade() {
        checkFixture()
        val arguments = InstrumentationRegistry.getArguments()
        val scenario = arguments.getString("scenario") ?: error("Fixture scenario required")
        val phase = arguments.getString("phase") ?: error("Fixture phase required")
        if(scenario in setOf("ownerless-device","ownerless-private","ownerless-draft","rich-owner")){
            assertEquals("normal",phase)
            assertFalse("Fresh additional fixture",journal.contains("status"))
            additionalLegacyScenario(scenario)
            return
        }
        assertTrue(scenario in setOf("match", "auth-only", "mismatch", "pending", "supported-pending", "other-owner", "orphan-chat", "retained-cache"))
        assertTrue(phase in setOf("normal", "interrupt", "retry"))
        if (phase == "retry") assertTrue("A real interrupted native stage must exist", journal.getString("status", null) == "in-progress")
        else assertTrue("Fresh fixture has no migration marker", !journal.contains("status"))
        assertLegacyAuthRetained()
        if (phase == "interrupt") {
            assertTrue("Only matched fixture can interrupt", scenario == "match")
            // Kill only the dedicated fixture process, at the actual mapper/native durable journal edge.
            val listener = SharedPreferences.OnSharedPreferenceChangeListener { prefs, key ->
                if (key == "status" && prefs.getString("status", null) == "in-progress") Process.killProcess(Process.myPid())
            }
            journal.registerOnSharedPreferenceChangeListener(listener)
            try {
                ActivityScenario.launch(MainActivity::class.java).use {
                    SystemClock.sleep(90_000)
                    error("Expected actual mapper interruption was not reached")
                }
            } finally { journal.unregisterOnSharedPreferenceChangeListener(listener) }
        }
        val matched = scenario in setOf("match", "retained-cache", "supported-pending", "other-owner")
        val allowed = matched || scenario == "auth-only"
        ActivityScenario.launch(MainActivity::class.java).use {
            if (allowed) {
                awaitCondition("Actual RN bootstrap migration marker not complete") { journal.getString("status", null) == "complete" }
                assertMapped(matched)
                assertSecureOwner()
                if (scenario == "supported-pending" || scenario == "other-owner") assertSocialMapped(scenario == "supported-pending")
                if (scenario in setOf("retained-cache", "other-owner", "auth-only")) {
                    val stored = readStorage()
                    assertTrue("No unowned legacy cache or feedback contents imported", stored.values.filterNotNull().none { value -> value.contains("synthetic retained only") || value.contains("synthetic retained feedback only") })
                    assertTrue("No unowned chat history under migrated owner", stored[CHAT] == null || stored[CHAT] == "[]")
                    if (scenario == "retained-cache" || scenario == "auth-only") {
                        assertTrue("No original A draft body or key under any RN mapped target", stored.values.filterNotNull().none {
                            it.contains("synthetic-A-lesson") || it.contains("synthetic-A-test") || it.contains("cutit:phien-do:v1:")
                        })
                        assertTrue("No A owner archive written", stored[OTHER_ARCHIVE] == null)
                        assertTrue("No active draft under B", (stored[LEARNING]?.let { JSONObject(it).optJSONObject("drafts")?.length() ?: 0 } ?: 0) == 0)
                        val js = JSONObject(checkNotNull(stored[JS_JOURNAL]))
                        assertEquals(2, js.getJSONObject("unownedRetained").getInt("draftCount"))
                        val archive = JSONObject(checkNotNull(stored[ARCHIVE])).getJSONObject("archive")
                        assertEquals(2, archive.getJSONObject("unownedRetained").getInt("draftCount"))
                    }
                    awaitCondition("Honest retained-data note missing") { containsLabel(instrumentation.uiAutomation.rootInActiveWindow, "legacy-migration-retained") }
                    val button = checkNotNull(findLabel(instrumentation.uiAutomation.rootInActiveWindow, "legacy-migration-retained-dismiss"))
                    assertTrue("Could not continue from retained-data note", button.performAction(AccessibilityNodeInfo.ACTION_CLICK))
                    awaitCondition("Actual learner App did not open after retention note") {
                        containsLabel(instrumentation.uiAutomation.rootInActiveWindow, "tab-learn") || containsLabel(instrumentation.uiAutomation.rootInActiveWindow, "Học")
                    }
                }
            } else {
                awaitCondition("Actual RN bootstrap did not block unsafe migration") {
                    containsLabel(instrumentation.uiAutomation.rootInActiveWindow, "legacy-migration-blocked")
                }
                assertTrue("Unsafe legacy state must not create a journal", !journal.contains("status"))
                assertTrue("Unsafe owner must not write auth", awaitNative { secure.get("becutit.auth", it) } == null)
                assertTrue("Unsafe legacy state must not write RN stores", readStorage().values.all { it == null })
            }
        }
        assertLegacyAuthRetained()
        val source = sourceSnapshot()
        val original = source.getJSONObject("values")
        assertTrue("Original device setting retained", JSONObject(original.getString("becutit.device")).getJSONObject("state").optBoolean("sfx", true) == false)
        if (scenario in setOf("match", "mismatch", "pending", "supported-pending", "other-owner", "retained-cache")) {
            assertEquals(25, JSONObject(original.getString("becutit.progress")).getJSONObject("state").getJSONObject("xpByDay").getInt(DAY))
            assertEquals(600, JSONObject(original.getString("becutit.learner")).getJSONObject("state").getJSONObject("activity").getInt(DAY))
            val originalSync = JSONObject(original.getString("becutit.sync"))
            assertEquals(EXPECTED_IDS, ids(originalSync))
            assertTrue("Original owner record unchanged", originalSync.optString("owner") == if (scenario == "mismatch") OTHER else OWNER)
        } else {
            assertTrue("No new legacy learner/sync data invented", !original.has("becutit.learner") && !original.has("becutit.progress") && !original.has("becutit.sync"))
        }
        if (scenario == "pending" || scenario == "supported-pending") assertTrue("Pending legacy queue retained", source.optBoolean("retainedSocialPending"))
        if (scenario == "supported-pending") retainedFixtureBytesUnchanged(social = true)
        if (scenario == "other-owner") assertTrue("Other-owner queue retained, not read", source.optBoolean("retainedUnownedSocial"))
        if (scenario == "orphan-chat" || scenario == "retained-cache") assertTrue("Orphan legacy chat retained", source.optBoolean("retainedChatHistory"))
        if (scenario == "retained-cache" || scenario == "auth-only") {
            assertEquals(2, source.getInt("retainedUnownedDraftCount"))
            assertTrue("Product offline WebView reader never returns original A draft names or body", !original.has("cutit:phien-do:v1:bai:u0al1") && !original.has("cutit:phien-do:v1:kiem-tra:u1") &&
                !source.toString().contains("synthetic-A-lesson") && !source.toString().contains("synthetic-A-test"))
            if (scenario == "auth-only") retainedFixtureBytesUnchanged(draftsOnly = true)
        }
        if (scenario == "retained-cache") {
            assertTrue("Unowned feedback presence retained, no body exported", source.optBoolean("retainedFeedbackDraft") && !original.has("becutit.feedback.draft"))
            retainedFixtureBytesUnchanged()
        }
        if (allowed) {
            val bridge = LegacyMigrationModule(react)
            val repeated = awaitNative { bridge.read(it) } as ReadableMap
            assertTrue("Repeat bootstrap cannot remigrate", repeated.getString("status") == "complete" && repeated.getString("ownerId") == OWNER)
            if (scenario == "retained-cache") assertTrue("Immutable retained categories", repeated.getBoolean("retainedChatHistory") && repeated.getBoolean("retainedFeedbackDraft"))
            if (scenario == "other-owner") assertTrue("Immutable retained unowned social count", repeated.getInt("retainedUnownedSocialCount") == 1)
            if (scenario == "retained-cache" || scenario == "auth-only") assertEquals(2, repeated.getInt("retainedUnownedDraftCount"))
            // Fixture-only logout simulation; original source remains but encrypted copy cannot return.
            awaitNative { secure.remove("becutit.auth", it) }
            val afterLogout = awaitNative { bridge.read(it) } as ReadableMap
            assertTrue("Logout cannot replay retained legacy auth", afterLogout.getString("status") == "complete" && afterLogout.getString("ownerId") == OWNER && awaitNative { secure.get("becutit.auth", it) } == null)
            // A new synthetic owner signs into the same fixture after logout. The old completed
            // marker remains bound to the original migration, and cannot overwrite the new auth.
            val another = JSONObject().put("userId", OTHER).put("refreshToken", "synthetic-other-owner-fixture-refresh")
                .put("kind", "account").put("recoveryCode", JSONObject.NULL).toString()
            awaitNative { secure.set("becutit.auth", another, it) }
            val afterSwitch = awaitNative { bridge.read(it) } as ReadableMap
            assertTrue("Owner switch cannot replay prior original", afterSwitch.getString("status") == "complete" && afterSwitch.getString("ownerId") == OWNER && awaitNative { secure.get("becutit.auth", it) } == another)
            if (scenario == "retained-cache" || scenario == "auth-only") {
                assertEquals(2, afterLogout.getInt("retainedUnownedDraftCount"))
                assertEquals(2, afterSwitch.getInt("retainedUnownedDraftCount"))
                retainedFixtureBytesUnchanged(draftsOnly = true)
            }
            verifiedMediaRef?.let { ref -> assertNativeRejected { OutboxMediaModule(react).resolveOutboxMedia(OWNER, SOCIAL_CID, MEDIA_ID, ref.getString("ref"),ref.getString("sha256"),ref.getDouble("size"),ref.getString("type"),it) } }
            assertLegacyAuthRetained()
        }
    }

    private companion object {
        const val FIXTURE = "vn.edu.uit.becutit.migrationfixture"
        const val OWNER = "11111111-1111-4111-8111-111111111111"
        const val OTHER = "44444444-4444-4444-8444-444444444444"
        const val TOKEN = "synthetic-offline-test-refresh-000000"
        const val DAY = "2026-12-28"
        const val LEARNING = "cutit_rn_learning_v1"
        const val SYNC = "cutit_rn_sync_v1"
        const val DEVICE = "cutit_rn_device_settings"
        const val CHAT = "cutit_rn_chat_history_v1:$OWNER"
        const val ARCHIVE = "cutit_rn_legacy_archive_v1:$OWNER"
        const val OTHER_ARCHIVE = "cutit_rn_legacy_archive_v1:$OTHER"
        const val JS_JOURNAL = "cutit_rn_legacy_migration_v1"
        const val LESSON_DRAFT = """{"fp":"synthetic-A-lesson-fingerprint","seedKey":"u0al1","answers":["synthetic-A-lesson-answer"],"at":1}"""
        const val TEST_DRAFT = """{"fp":"synthetic-A-test-fingerprint","seedKey":"u1-test-3","answers":["synthetic-A-test-answer"],"at":2}"""
        const val SOCIAL = "cutit_rn_social_outbox_v1:$OWNER"
        const val SOCIAL_CID = "55555555-5555-4555-8555-555555555555"
        const val MEDIA_ID = "66666666-6666-4666-8666-666666666666"
        const val TEXT_ID = "77777777-7777-4777-8777-777777777777"
        val EXPECTED_IDS = setOf("22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333")
    }
}
