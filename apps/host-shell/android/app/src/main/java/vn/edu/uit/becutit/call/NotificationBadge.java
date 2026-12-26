package vn.edu.uit.becutit.call;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.RectF;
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

        paint.setColor(cream);
        canvas.drawCircle(64, 64, 62, paint);
        paint.setColor(context.getColor(BACKGROUNDS[index]));
        canvas.drawCircle(64, 64, 56, paint);

        paint.setColor(cream);
        paint.setTypeface(Typeface.create("sans-serif-rounded", Typeface.BOLD));
        paint.setTextSize(72);
        Rect bounds = new Rect();
        paint.getTextBounds(initial, 0, initial.length(), bounds);
        if (bounds.width() > 76 || bounds.height() > 82) {
            paint.setTextSize(72 * Math.min(76f / bounds.width(), 82f / bounds.height()));
            paint.getTextBounds(initial, 0, initial.length(), bounds);
        }
        canvas.drawText(initial, 62 - bounds.exactCenterX(), 61 - bounds.exactCenterY(), paint);

        if (cutit == null) return result;

        paint.setColor(cream);
        canvas.drawCircle(96, 96, 18, paint);
        paint.setColor(context.getColor(R.color.notification_badge_gold));
        canvas.drawCircle(96, 96, 15, paint);
        // Ảnh chân dung có tỉ lệ riêng, giữ nguyên khi đặt lên con dấu.
        float height = 28f * cutit.getHeight() / cutit.getWidth();
        canvas.drawBitmap(cutit, null, new RectF(82, 96 - height / 2, 110, 96 + height / 2), paint);
        return result;
    }
}
