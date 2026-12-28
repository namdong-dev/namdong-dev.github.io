"""
지점 사진의 축소본을 만듭니다.

images/*.jpg 원본에서
  - images/w1280/  긴 변 1280px (지점 사진 목록용)
  - images/w400/   긴 변 400px  (지도 팝업용)
을 만들고, 촬영 위치 등 사진 정보(EXIF)는 지웁니다.

사진을 추가하거나 바꾼 뒤 저장소 폴더에서 실행하세요.
    pip install Pillow
    python tools/make_thumbnails.py
"""
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "images"
SIZES = {"w1280": 1280, "w400": 400}


def main():
    sources = sorted(p for p in SRC.iterdir() if p.suffix.lower() in (".jpg", ".jpeg", ".png"))
    for name, size in SIZES.items():
        out_dir = SRC / name
        out_dir.mkdir(exist_ok=True)
        for src in sources:
            out = out_dir / (src.stem + ".jpg")
            with Image.open(src) as im:
                im = ImageOps.exif_transpose(im).convert("RGB")
                im.thumbnail((size, size), Image.LANCZOS)
                im.save(out, "JPEG", quality=80, optimize=True, progressive=True)
            print(f"{out.relative_to(ROOT)}  {out.stat().st_size // 1024}KB")


if __name__ == "__main__":
    main()
