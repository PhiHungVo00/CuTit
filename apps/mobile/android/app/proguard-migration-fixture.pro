# CHỈ dùng khi -PrnMigrationFixture=true (gói .migrationfixture, không bao giờ phát hành).
# APK instrumentation không mang theo thư viện đã có trong app, nên bản release thử phải
# giữ các lớp mà AndroidX Test và bài kiểm gọi tới. Thiếu luật này app chết ngay lúc mở:
# NoClassDefFoundError androidx.tracing.Trace trong AndroidJUnitRunner.onCreate.
-dontobfuscate
-dontwarn **
-keep class kotlin.** { *; }
-keep class kotlinx.coroutines.** { *; }
-keep class androidx.** { *; }
-keep interface androidx.** { *; }
-keep class com.google.common.util.concurrent.** { *; }
-keep class com.facebook.react.** { *; }
-keep class org.asyncstorage.** { *; }
-keep class vn.edu.uit.becutit.rn.** { *; }
