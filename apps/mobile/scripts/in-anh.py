"""Thu nhỏ ảnh thử còn ngang 411 px rồi in base64 (WebP) ra nhật ký CI, mỗi ảnh một dòng: ANH <tên> <dữ liệu>."""
import base64
import io
import subprocess
import sys
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    subprocess.run([sys.executable, '-m', 'pip', 'install', '--quiet', '--break-system-packages', 'pillow==12.0.0'], check=True)
    # Thư mục gói người dùng vừa được tạo nên tiến trình này chưa biết.
    import site
    site.addsitedir(site.getusersitepackages())
    from PIL import Image

for path in sorted(Path(sys.argv[1]).glob('*.png')):
    image = Image.open(path).convert('RGB')
    image = image.resize((411, round(image.height * 411 / image.width)), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    image.save(out, 'WEBP', quality=62)
    print('ANH', path.stem, base64.b64encode(out.getvalue()).decode(), flush=True)
