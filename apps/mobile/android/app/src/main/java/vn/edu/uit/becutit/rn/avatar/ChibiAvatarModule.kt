package vn.edu.uit.becutit.rn.avatar

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.util.Base64
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Ghép các lớp ảnh nhân vật chibi giống hệt web (`chibiArt.ts` + `rasterLayers.ts`).
 * Đọc WebP tĩnh từ `assets/avatar/` — không gọi mạng, không cần thư viện ngoài.
 */
class ChibiAvatarModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {

    private val executor = Executors.newFixedThreadPool(2)
    private val bitmapLock = Any()
    private val bitmapCache = HashMap<String, Bitmap>()
    private val previewCache = object : LinkedHashMap<String, String>(64, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, String>?): Boolean =
            size > 96
    }

    override fun getName() = "CuTitChibiAvatar"

    @ReactMethod
    fun renderPreview(code: String, promise: Promise) {
        val plan = try {
            parsePlan(code)
        } catch (err: Exception) {
            promise.reject("E_INVALID_CHIBI", err)
            return
        }
        val cacheKey = code.substring(0, 4) + code.substring(5, 8)
        synchronized(previewCache) {
            previewCache[cacheKey]?.let {
                promise.resolve(it)
                return
            }
        }
        if (executor.isShutdown) {
            promise.reject("E_CANCELLED", "Module invalidated")
            return
        }
        try {
            executor.execute {
                try {
                    val bmp = composite(plan, opaque = false)
                    val out = ByteArrayOutputStream()
                    try {
                        bmp.compress(Bitmap.CompressFormat.PNG, 100, out)
                    } finally {
                        bmp.recycle()
                    }
                    val dataUri = "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
                    synchronized(previewCache) {
                        previewCache[cacheKey] = dataUri
                    }
                    promise.resolve(dataUri)
                } catch (err: Exception) {
                    promise.reject("E_RENDER_FAILED", err)
                }
            }
        } catch (err: RejectedExecutionException) {
            promise.reject("E_CANCELLED", err)
        }
    }

    @ReactMethod
    fun exportJpeg(code: String, promise: Promise) {
        val plan = try {
            parsePlan(code)
        } catch (err: Exception) {
            promise.reject("E_INVALID_CHIBI", err)
            return
        }
        if (executor.isShutdown) {
            promise.reject("E_CANCELLED", "Module invalidated")
            return
        }
        try {
            executor.execute {
                try {
                    val bmp = composite(plan, opaque = true)
                    val bytes = try {
                        compressJpeg(bmp)
                    } finally {
                        bmp.recycle()
                    }
                    promise.resolve(Base64.encodeToString(bytes, Base64.NO_WRAP))
                } catch (err: Exception) {
                    promise.reject("E_EXPORT_FAILED", err)
                }
            }
        } catch (err: RejectedExecutionException) {
            promise.reject("E_CANCELLED", err)
        }
    }

    override fun invalidate() {
        executor.shutdownNow()
        synchronized(bitmapLock) {
            bitmapCache.clear()
        }
        synchronized(previewCache) {
            previewCache.clear()
        }
        super.invalidate()
    }

    private fun compressJpeg(bmp: Bitmap): ByteArray {
        val out = ByteArrayOutputStream()
        for (q in intArrayOf(85, 70, 55, 40, 30)) {
            out.reset()
            bmp.compress(Bitmap.CompressFormat.JPEG, q, out)
            if (out.size() <= MAX_BYTES) return out.toByteArray()
        }
        throw IllegalStateException("avatar_too_big")
    }

    private fun loadBitmap(assetPath: String): Bitmap {
        synchronized(bitmapLock) {
            bitmapCache[assetPath]?.let { if (!it.isRecycled) return it }
        }
        val opts = BitmapFactory.Options().apply {
            inPreferredConfig = Bitmap.Config.ARGB_8888
            inScaled = false
        }
        val decoded = context.assets.open(assetPath).use { input ->
            BitmapFactory.decodeStream(input, null, opts)
        } ?: error("Cannot decode asset: $assetPath")
        synchronized(bitmapLock) {
            val existing = bitmapCache[assetPath]
            if (existing != null && !existing.isRecycled) {
                decoded.recycle()
                return existing
            }
            bitmapCache[assetPath] = decoded
            return decoded
        }
    }

    private data class Plan(
        val art: String,
        val legacy: Boolean,
        val short: String?,
        val face: String,
        val outfit: String?,
        val accessory: String?,
        val hat: Boolean,
        val snugHat: Boolean,
        val scarf: Boolean,
        val glasses: Boolean,
        val backdrop: Int,
    )

    private fun parsePlan(code: String): Plan {
        require(code.length == 8) { "Invalid chibi code length" }
        val hair = code[0] - '0'
        val faceIdx = code[1] - '0'
        val outfitIdx = code[2] - '0'
        val accIdx = code[3] - '0'
        val bgIdx = code[4] - '0'
        val hat = code[5] == '1'
        val scarf = code[6] == '1'
        val glasses = code[7] == '1'
        require(hair in 0..7 && faceIdx in 0..3 && outfitIdx in 0..4 && accIdx in 0..2 && bgIdx in 0..3) {
            "Invalid chibi code range"
        }
        require((code[5] == '0' || code[5] == '1') && (code[6] == '0' || code[6] == '1') && (code[7] == '0' || code[7] == '1')) {
            "Invalid chibi toggles"
        }
        val short = SHORT_HAIR[hair]
        val face = FACE_ART[faceIdx]
        val outfit = OUTFIT_ART[outfitIdx]
        val accessory = ACCESSORY_ART[accIdx]
        val legacy = hair < 4 && hat && scarf && outfitIdx != 4
        val art = if (legacy) {
            short ?: accessory ?: (if (glasses) "glasses" else null) ?: outfit ?: "original"
        } else {
            BARE_HAIR[hair]
        }
        return Plan(
            art = art,
            legacy = legacy,
            short = if (!legacy) short else null,
            face = face,
            outfit = if (art != outfit) outfit else null,
            accessory = if (art != accessory) accessory else null,
            hat = hat,
            snugHat = hair >= 4,
            scarf = scarf,
            glasses = glasses && (art != "glasses" || face != "smile"),
            backdrop = Color.parseColor(BACKDROP_COLORS[bgIdx]),
        )
    }

    private fun composite(plan: Plan, opaque: Boolean): Bitmap {
        val art = if (plan.art == "glasses" && plan.face != "smile") "original" else plan.art
        val raster = if (plan.short != null) {
            "bare-" + (RASTER_NAMES[plan.short] ?: plan.short)
        } else {
            RASTER_NAMES[art] ?: art
        }
        val baseAsset = if (plan.short != null) "avatar/layers/$raster.webp" else ART_ASSETS.getValue(art)
        val faceAsset = if (art == "glasses") null else "avatar/layers/$raster-face.webp"
        val outfitAsset = if (plan.outfit != null && (plan.legacy || plan.outfit == "blouse")) {
            ART_ASSETS[plan.outfit]
        } else {
            null
        }
        val accAsset = plan.accessory?.let { ART_ASSETS[it] }
        val sourceAsset = if (!plan.legacy && plan.scarf) ART_ASSETS["original"] else null
        val hatAsset = if (!plan.legacy && plan.hat) ART_ASSETS["hat"] else null

        val base = loadBitmap(baseAsset)
        val face = faceAsset?.let { loadBitmap(it) }
        val outfit = outfitAsset?.let { loadBitmap(it) }
        val accessory = accAsset?.let { loadBitmap(it) }
        val source = sourceAsset?.let { loadBitmap(it) }
        val hat = hatAsset?.let { loadBitmap(it) }

        val canvasBmp = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(canvasBmp)
        val drawPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        val fullDst = Rect(0, 0, SIZE, SIZE)

        if (hat != null) hatRear(canvas, hat, drawPaint, plan.snugHat)
        canvas.drawBitmap(base, null, fullDst, drawPaint)
        if (face != null) faceLayers(canvas, face, plan.face, drawPaint)
        if (plan.legacy) {
            if (outfit != null) blendPatch(canvasBmp, canvas, outfit, LEGACY_OUTFIT_BOX, isHat = false, drawPaint)
        } else {
            if (plan.outfit == "blouse" && outfit != null) {
                blouseLayer(canvasBmp, canvas, outfit, drawPaint)
            } else if (plan.outfit != null && plan.outfit != "blouse") {
                TINTS[plan.outfit]?.let { dyeShirt(canvasBmp, it) }
            }
            if (source != null && plan.scarf) scarfLayer(canvasBmp, canvas, source, drawPaint)
            if (hat != null) hatLayer(canvasBmp, canvas, hat, drawPaint, plan.snugHat)
        }
        if (accessory != null && plan.accessory != null) {
            when {
                plan.hat && plan.snugHat ->
                    snugHatDecoration(canvasBmp, canvas, accessory, plan.accessory == "flower", drawPaint)
                plan.hat ->
                    blendPatch(canvasBmp, canvas, accessory, HAT_BOXES.getValue(plan.accessory), isHat = true, drawPaint)
                else ->
                    hairDecoration(canvasBmp, canvas, accessory, plan.accessory == "flower", drawPaint)
            }
        }
        if (plan.glasses) drawGlassesFrames(canvas)

        if (!opaque && plan.hat) return canvasBmp

        val result = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888)
        val resultCanvas = Canvas(result)
        if (opaque) resultCanvas.drawColor(plan.backdrop)
        val offsetY = if (plan.hat) 0f else -((SIZE * 0.075f).roundToInt().toFloat())
        resultCanvas.drawBitmap(canvasBmp, 0f, offsetY, drawPaint)
        canvasBmp.recycle()
        return result
    }

    private fun hatFit(snug: Boolean): Triple<Float, Float, Float> =
        if (snug) Triple(0.035f, 0.064f, 0.93f) else Triple(0f, 0f, 1f)

    private fun hatRear(canvas: Canvas, hat: Bitmap, paint: Paint, snug: Boolean) {
        val (fx, fy, fs) = hatFit(snug)
        val dst = RectF(fx * SIZE, fy * SIZE, (fx + fs) * SIZE, (fy + fs) * SIZE)
        canvas.drawBitmap(hat, null, dst, paint)
    }

    private fun hatShadow(intoBmp: Bitmap, intoCanvas: Canvas, paint: Paint) {
        val (fx, fy, fs) = hatFit(true)
        val shadowBmp = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888)
        val shadowCanvas = Canvas(shadowBmp)
        shadowCanvas.save()
        shadowCanvas.translate(fx * SIZE, fy * SIZE)
        shadowCanvas.scale(fs * SIZE, fs * SIZE)
        val path = Path().apply {
            moveTo(0.14f, 0.413f)
            cubicTo(0.32f, 0.313f, 0.449f, 0.307f, 0.505f, 0.317f)
            cubicTo(0.655f, 0.314f, 0.788f, 0.389f, 0.86f, 0.427f)
        }
        val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 0.025f
            strokeCap = Paint.Cap.ROUND
            color = Color.argb((0.29f * 255f).roundToInt(), 52, 33, 26)
            maskFilter = BlurMaskFilter(1f / (fs * SIZE), BlurMaskFilter.Blur.NORMAL)
        }
        shadowCanvas.drawPath(path, strokePaint)
        shadowCanvas.restore()

        val count = SIZE * SIZE
        val strokes = IntArray(count)
        val hair = IntArray(count)
        shadowBmp.getPixels(strokes, 0, SIZE, 0, 0, SIZE, SIZE)
        intoBmp.getPixels(hair, 0, SIZE, 0, 0, SIZE, SIZE)
        for (i in 0 until count) {
            val sp = strokes[i]
            val sa = Color.alpha(sp)
            if (sa == 0) continue
            val hp = hair[i]
            val ha = Color.alpha(hp)
            if (ha == 0) {
                strokes[i] = 0
                continue
            }
            val dark = clamp((138f - maxOf(Color.red(hp), Color.green(hp), Color.blue(hp))) / 48f)
            val na = (sa * dark * ha / 255f).roundToInt().coerceIn(0, 255)
            strokes[i] = Color.argb(na, Color.red(sp), Color.green(sp), Color.blue(sp))
        }
        shadowBmp.setPixels(strokes, 0, SIZE, 0, 0, SIZE, SIZE)
        intoCanvas.drawBitmap(shadowBmp, 0f, 0f, paint)
        shadowBmp.recycle()
    }

    private fun hatLayer(intoBmp: Bitmap, intoCanvas: Canvas, hat: Bitmap, paint: Paint, snug: Boolean) {
        val (fx, fy, fs) = hatFit(snug)
        if (snug) hatShadow(intoBmp, intoCanvas, paint)
        intoCanvas.save()
        intoCanvas.translate(fx * SIZE, fy * SIZE)
        intoCanvas.scale(fs * SIZE, fs * SIZE)
        val clip = Path().apply {
            moveTo(0f, 0f)
            lineTo(1f, 0f)
            lineTo(1f, 0.518f)
            cubicTo(0.859f, 0.403f, 0.680f, 0.301f, 0.505f, 0.299f)
            cubicTo(0.32f, 0.291f, 0.147f, 0.381f, 0f, 0.519f)
            close()
        }
        intoCanvas.clipPath(clip)
        intoCanvas.drawBitmap(hat, null, RectF(0f, 0f, 1f, 1f), paint)
        intoCanvas.restore()
    }

    private fun faceLayers(canvas: Canvas, atlas: Bitmap, face: String, paint: Paint) {
        val width = 128
        val height = 90
        val expr = EXPRESSION_LAYERS.getValue(face)
        val tiles = intArrayOf(0, 4, expr[0], expr[1], expr[2])
        val dst = Rect(64, 114, 64 + width, 114 + height)
        for (tile in tiles) {
            val src = Rect(tile * width, 0, (tile + 1) * width, height)
            canvas.drawBitmap(atlas, src, dst, paint)
        }
    }

    private fun blendPatch(
        intoBmp: Bitmap,
        intoCanvas: Canvas,
        image: Bitmap,
        box: FloatArray,
        isHat: Boolean,
        paint: Paint,
    ) {
        val patchBmp = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888)
        val patchCanvas = Canvas(patchBmp)
        patchCanvas.drawBitmap(image, null, Rect(0, 0, SIZE, SIZE), paint)

        val count = SIZE * SIZE
        val patch = IntArray(count)
        patchBmp.getPixels(patch, 0, SIZE, 0, 0, SIZE, SIZE)
        val hatPixels = if (isHat) {
            IntArray(count).also { intoBmp.getPixels(it, 0, SIZE, 0, 0, SIZE, SIZE) }
        } else {
            null
        }

        val x0 = box[0] * SIZE
        val y0 = box[1] * SIZE
        val x1 = box[2] * SIZE
        val y1 = box[3] * SIZE
        for (y in 0 until SIZE) {
            for (x in 0 until SIZE) {
                val i = y * SIZE + x
                val pp = patch[i]
                val pa = Color.alpha(pp)
                if (pa == 0) continue
                val d = if (!isHat) {
                    y - y0
                } else {
                    minOf(x - x0, y - y0, x1 - x, y1 - y)
                }
                val tint = if (hatPixels != null) {
                    val hp = hatPixels[i]
                    val hr = Color.red(hp)
                    val hg = Color.green(hp)
                    val hb = Color.blue(hp)
                    val ha = Color.alpha(hp)
                    minOf(
                        (hr - 162f) / 26f,
                        (hr - hg - 12f) / 16f,
                        (hg - hb - 8f) / 16f,
                        ha / 255f,
                    )
                } else {
                    1f
                }
                val factor = max(0f, minOf(d / 2f, tint, 1f))
                val na = (pa * factor).roundToInt().coerceIn(0, 255)
                patch[i] = Color.argb(na, Color.red(pp), Color.green(pp), Color.blue(pp))
            }
        }
        patchBmp.setPixels(patch, 0, SIZE, 0, 0, SIZE, SIZE)
        intoCanvas.drawBitmap(patchBmp, 0f, 0f, paint)
        patchBmp.recycle()
    }

    private fun fabricStrength(r: Int, g: Int, b: Int): Float = minOf(
        clamp((r - 78f) / 48f),
        clamp((r - g - 9f) / 17f),
        clamp((g - b - 3f) / 13f),
        clamp((236f - r) / 30f),
    )

    private fun dyeShirt(intoBmp: Bitmap, tint: IntArray) {
        val pixels = IntArray(SIZE * SIZE)
        intoBmp.getPixels(pixels, 0, SIZE, 0, 0, SIZE, SIZE)
        val x0 = ceil(SHIRT_BOX[0] * SIZE).toInt().coerceAtLeast(0)
        val y0 = ceil(SHIRT_BOX[1] * SIZE).toInt().coerceAtLeast(0)
        val x1 = (SHIRT_BOX[2] * SIZE).toInt().coerceAtMost(SIZE)
        val y1 = (SHIRT_BOX[3] * SIZE).toInt().coerceAtMost(SIZE)
        for (y in y0 until y1) {
            for (x in x0 until x1) {
                val i = y * SIZE + x
                val px = pixels[i]
                val a = Color.alpha(px)
                if (a == 0) continue
                val r = Color.red(px)
                val g = Color.green(px)
                val b = Color.blue(px)
                val f = fabricStrength(r, g, b)
                val nr = (r + tint[0] * f).roundToInt().coerceIn(0, 255)
                val ng = (g + tint[1] * f).roundToInt().coerceIn(0, 255)
                val nb = (b + tint[2] * f).roundToInt().coerceIn(0, 255)
                pixels[i] = Color.argb(a, nr, ng, nb)
            }
        }
        intoBmp.setPixels(pixels, 0, SIZE, 0, 0, SIZE, SIZE)
    }

    private fun overlayPixels(
        intoBmp: Bitmap,
        intoCanvas: Canvas,
        image: Bitmap,
        box: FloatArray,
        paint: Paint,
        offsetY: Float = 0f,
        opacity: (x: Float, y: Float, topPx: Int, underPx: Int) -> Float,
    ) {
        val srcBmp = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888)
        val srcCanvas = Canvas(srcBmp)
        srcCanvas.drawBitmap(image, null, Rect(0, 0, SIZE, SIZE), paint)

        val count = SIZE * SIZE
        val src = IntArray(count)
        val existing = IntArray(count)
        val out = IntArray(count)
        srcBmp.getPixels(src, 0, SIZE, 0, 0, SIZE, SIZE)
        intoBmp.getPixels(existing, 0, SIZE, 0, 0, SIZE, SIZE)

        val x0 = box[0] * SIZE
        val y0 = box[1] * SIZE
        val x1 = box[2] * SIZE
        val y1 = box[3] * SIZE
        val offset = (offsetY * SIZE).roundToInt()
        val startY = ceil(y0).toInt().coerceAtLeast(0)
        val startX = ceil(x0).toInt().coerceAtLeast(0)
        var y = startY
        while (y < y1 && y + offset < SIZE) {
            if (y + offset >= 0) {
                var x = startX
                while (x < x1 && x < SIZE) {
                    val s = y * SIZE + x
                    val i = (y + offset) * SIZE + x
                    val bounded = clamp(minOf(x - x0, y - y0, x1 - x, y1 - y) / 1.5f)
                    val topPx = src[s]
                    val underPx = existing[i]
                    val f = bounded * clamp(opacity(x.toFloat() / SIZE, (y + offset).toFloat() / SIZE, topPx, underPx))
                    if (f > 0f) {
                        val na = (Color.alpha(topPx) * f).roundToInt().coerceIn(0, 255)
                        out[i] = Color.argb(na, Color.red(topPx), Color.green(topPx), Color.blue(topPx))
                    }
                    x++
                }
            }
            y++
        }
        srcBmp.setPixels(out, 0, SIZE, 0, 0, SIZE, SIZE)
        intoCanvas.drawBitmap(srcBmp, 0f, 0f, paint)
        srcBmp.recycle()
    }

    private fun blouseLayer(intoBmp: Bitmap, intoCanvas: Canvas, image: Bitmap, paint: Paint) {
        overlayPixels(intoBmp, intoCanvas, image, BLOUSE_BOX, paint) { _, y, _, underPx ->
            val ur = Color.red(underPx)
            val ug = Color.green(underPx)
            val ub = Color.blue(underPx)
            val collar = if (y < 0.875f) {
                clamp((ur - 189f) / 42f) * clamp((ur - ug - 13f) / 18f) * 0.85f
            } else {
                0f
            }
            max(fabricStrength(ur, ug, ub), collar)
        }
    }

    private fun scarfLayer(intoBmp: Bitmap, intoCanvas: Canvas, image: Bitmap, paint: Paint) {
        overlayPixels(intoBmp, intoCanvas, image, SCARF_BOX, paint) { x, y, topPx, underPx ->
            val tr = Color.red(topPx)
            val tg = Color.green(topPx)
            val tb = Color.blue(topPx)
            val spread = maxOf(tr, tg, tb) - minOf(tr, tg, tb)
            val check = clamp((36f - spread) / 17f)
            val delta = y - 0.80f
            val left = x >= 0.403f - delta * 0.52f && x <= 0.459f - delta * 0.23f
            val right = x >= 0.547f + delta * 0.24f && x <= 0.597f + delta * 0.51f
            if (!left && !right) {
                0f
            } else {
                val ur = Color.red(underPx)
                val ug = Color.green(underPx)
                val ub = Color.blue(underPx)
                val cloth = max(
                    fabricStrength(ur, ug, ub),
                    clamp((ur - 112f) / 41f) * clamp((ur - ub - 10f) / 20f),
                )
                check * cloth
            }
        }
    }

    private fun decorationBox(flower: Boolean): FloatArray =
        if (flower) FLOWER_DEC_BOX else BOW_DEC_BOX

    private fun decorationPigment(flower: Boolean, px: Int): Float {
        val r = Color.red(px)
        val g = Color.green(px)
        val b = Color.blue(px)
        val pink = clamp((r - g - (if (flower) 32f else 43f)) / 13f) *
            clamp(((if (flower) 46f else 35f) - g + b) / 21f)
        val leaf = if (flower) {
            clamp((g - r + 8f) / 16f) * clamp((g - b - 7f) / 17f)
        } else {
            0f
        }
        return max(pink, leaf)
    }

    private fun hairDecoration(intoBmp: Bitmap, intoCanvas: Canvas, image: Bitmap, flower: Boolean, paint: Paint) {
        overlayPixels(intoBmp, intoCanvas, image, decorationBox(flower), paint, offsetY = 0.12f) { _, _, topPx, underPx ->
            val hair = clamp((120f - maxOf(Color.red(underPx), Color.green(underPx), Color.blue(underPx))) / 40f)
            decorationPigment(flower, topPx) * hair
        }
    }

    private fun snugHatDecoration(intoBmp: Bitmap, intoCanvas: Canvas, image: Bitmap, flower: Boolean, paint: Paint) {
        val propBmp = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888)
        val propCanvas = Canvas(propBmp)
        overlayPixels(propBmp, propCanvas, image, decorationBox(flower), paint) { _, _, topPx, _ ->
            decorationPigment(flower, topPx)
        }
        val (fx, fy, fs) = hatFit(true)
        val dst = RectF(fx * SIZE, fy * SIZE, (fx + fs) * SIZE, (fy + fs) * SIZE)
        intoCanvas.drawBitmap(propBmp, null, dst, paint)
        propBmp.recycle()
    }

    private fun drawGlassesFrames(canvas: Canvas) {
        val s = SIZE.toFloat()
        val path = Path().apply {
            addOval(RectF((0.369f - 0.09f) * s, (0.606f - 0.087f) * s, (0.369f + 0.09f) * s, (0.606f + 0.087f) * s), Path.Direction.CW)
            addOval(RectF((0.623f - 0.088f) * s, (0.606f - 0.087f) * s, (0.623f + 0.088f) * s, (0.606f + 0.087f) * s), Path.Direction.CW)
            moveTo(0.458f * s, 0.606f * s)
            cubicTo(0.482f * s, 0.583f * s, 0.514f * s, 0.584f * s, 0.535f * s, 0.606f * s)
        }
        val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 0.0058f * s
            color = Color.parseColor("#563421")
        }
        canvas.drawPath(path, stroke)
    }

    private fun clamp(value: Float): Float = max(0f, min(1f, value))

    private companion object {
        const val SIZE = 256
        const val MAX_BYTES = 36 * 1024

        val BACKDROP_COLORS = arrayOf("#e6eee0", "#faecd4", "#ece8f3", "#e0edf4")
        val SHORT_HAIR = arrayOf<String?>(null, "side", "straight", "wave", null, null, null, null)
        val BARE_HAIR = arrayOf("bare", "bare", "bare", "bare", "bob", "long", "pony", "braids")
        val FACE_ART = arrayOf("smile", "wink", "laugh", "wonder")
        val OUTFIT_ART = arrayOf<String?>(null, "green", "indigo", "ochre", "blouse")
        val ACCESSORY_ART = arrayOf<String?>(null, "bow", "flower")

        val SHIRT_BOX = floatArrayOf(0.255f, 0.809f, 0.748f, 0.982f)
        val LEGACY_OUTFIT_BOX = floatArrayOf(0f, 0.803f, 1f, 1f)
        val BLOUSE_BOX = floatArrayOf(0.265f, 0.808f, 0.745f, 0.977f)
        val SCARF_BOX = floatArrayOf(0.303f, 0.802f, 0.704f, 0.966f)
        val BOW_DEC_BOX = floatArrayOf(0.669f, 0.187f, 0.843f, 0.361f)
        val FLOWER_DEC_BOX = floatArrayOf(0.614f, 0.172f, 0.777f, 0.303f)

        val HAT_BOXES = mapOf(
            "bow" to floatArrayOf(0.653f, 0.188f, 0.865f, 0.371f),
            "flower" to floatArrayOf(0.604f, 0.166f, 0.79f, 0.31f),
        )

        val TINTS = mapOf(
            "green" to intArrayOf(-37, 17, -3),
            "indigo" to intArrayOf(-90, -18, 48),
            "ochre" to intArrayOf(45, 36, -8),
        )

        val EXPRESSION_LAYERS = mapOf(
            "smile" to intArrayOf(1, 2, 3),
            "wink" to intArrayOf(1, 5, 3),
            "laugh" to intArrayOf(6, 7, 3),
            "wonder" to intArrayOf(1, 2, 8),
        )

        val RASTER_NAMES = mapOf(
            "side" to "hair",
            "straight" to "hair-straight",
            "wave" to "hair-wave",
            "bare" to "bare-bare",
            "bob" to "bare-bob",
            "long" to "bare-long",
            "pony" to "bare-pony",
            "braids" to "bare-braids",
            "indigo" to "outfit-indigo",
            "ochre" to "outfit-gold",
            "bow" to "accessory-bow",
            "flower" to "accessory-flower",
        )

        val ART_ASSETS = mapOf(
            "original" to "avatar/original.webp",
            "side" to "avatar/hair.webp",
            "green" to "avatar/green.webp",
            "glasses" to "avatar/glasses.webp",
            "straight" to "avatar/hair-straight.webp",
            "wave" to "avatar/hair-wave.webp",
            "indigo" to "avatar/outfit-indigo.webp",
            "ochre" to "avatar/outfit-gold.webp",
            "bow" to "avatar/accessory-bow.webp",
            "flower" to "avatar/accessory-flower.webp",
            "bare" to "avatar/bare-bare.webp",
            "bob" to "avatar/bare-bob.webp",
            "long" to "avatar/bare-long.webp",
            "pony" to "avatar/layers/bare-pony.webp",
            "braids" to "avatar/bare-braids.webp",
            "blouse" to "avatar/bare-blouse.webp",
            "hat" to "avatar/bare-hat.webp",
        )
    }
}
