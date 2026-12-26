package vn.edu.uit.becutit.call;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;

import java.text.Normalizer;

import vn.edu.uit.becutit.R;

/** Huy hiệu người gửi / gọi, vẽ hoàn toàn từ tài nguyên cục bộ. */
final class NotificationBadge {
    private static final int SIZE = 128;
    private static final int[] BACKGROUNDS = {
            R.color.notification_badge_green,
            R.color.notification_badge_wood,
            R.color.notification_badge_ochre
    };

    private NotificationBadge() {}

    static Bitmap draw(Context context, String name) {
        Bitmap cutit = BitmapFactory.decodeResource(context.getResources(), R.drawable.cutit_chan_dung);
        String initial = NotificationInitial.of(name);
        if (initial.isEmpty()) return cutit;

        int size = Math.max(SIZE, context.getResources()
                .getDimensionPixelSize(android.R.dimen.notification_large_icon_width));
        Bitmap result = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(result);
        float scale = (float) size / SIZE;
        canvas.scale(scale, scale);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        int cream = context.getColor(R.color.app_background);
        int hash = Normalizer.normalize(name, Normalizer.Form.NFC).hashCode();
        int index = (hash & Integer.MAX_VALUE) % BACKGROUNDS.length;
        int senderColor = context.getColor(BACKGROUNDS[index]);

        paint.setColor(cream);
        canvas.drawCircle(64, 64, 62, paint);

        if (cutit == null) {
            paint.setColor(senderColor);
            canvas.drawCircle(64, 64, 56, paint);
            paint.setColor(cream);
            drawInitial(canvas, paint, initial, 64, 64, 72, 76, 82);
            return result;
        }

        paint.setColor(context.getColor(R.color.notification_badge_gold));
        canvas.drawCircle(64, 64, 57, paint);
        drawPortrait(canvas, paint, cutit);

        paint.setColor(cream);
        canvas.drawCircle(99, 99, 28, paint);
        paint.setColor(senderColor);
        canvas.drawCircle(99, 99, 24, paint);
        paint.setColor(cream);
        drawInitial(canvas, paint, initial, 99, 99, 34, 36, 36);
        return result;
    }

    private static void drawPortrait(Canvas canvas, Paint paint, Bitmap cutit) {
        // Quy đổi vùng có hình từ ảnh gốc 320 × 320 sang kích thước bitmap đã giải mã.
        float sourceScaleX = cutit.getWidth() / 320f;
        float sourceScaleY = cutit.getHeight() / 320f;
        RectF source = new RectF(6 * sourceScaleX, 14 * sourceScaleY,
                314 * sourceScaleX, 306 * sourceScaleY);
        float halfHeight = 56 * source.height() / source.width();
        RectF destination = new RectF(62 - 56, 68 - halfHeight, 62 + 56, 68 + halfHeight);
        Matrix transform = new Matrix();
        transform.setRectToRect(source, destination, Matrix.ScaleToFit.FILL);

        // Mép bitmap trong suốt nên CLAMP giữ được nền vàng quanh chân dung.
        BitmapShader portrait = new BitmapShader(cutit, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
        portrait.setLocalMatrix(transform);
        paint.setShader(portrait);
        canvas.drawCircle(64, 64, 57, paint);
        paint.setShader(null);
    }

    private static void drawInitial(Canvas canvas, Paint paint, String initial,
            float centerX, float centerY, float textSize, int maxWidth, int maxHeight) {
        paint.setTypeface(Typeface.create("sans-serif-rounded", Typeface.BOLD));
        paint.setTextSize(textSize);
        Rect bounds = new Rect();
        paint.getTextBounds(initial, 0, initial.length(), bounds);
        while (bounds.width() > maxWidth || bounds.height() > maxHeight) {
            float ratio = Math.max((float) bounds.width() / maxWidth, (float) bounds.height() / maxHeight);
            paint.setTextSize(paint.getTextSize() / ratio);
            paint.getTextBounds(initial, 0, initial.length(), bounds);
        }
        canvas.drawText(initial, centerX - bounds.exactCenterX(), centerY - bounds.exactCenterY(), paint);
    }
}
