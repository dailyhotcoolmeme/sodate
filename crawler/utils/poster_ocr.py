"""인스타 포스터의 무료 로컬 OCR. 외부 AI/유료 OCR API는 사용하지 않는다."""
import hashlib
import io
import subprocess
from urllib.parse import urlsplit

import httpx
from PIL import Image, ImageOps


class PosterOCR:
    def __init__(self):
        self.cache = {}
        self.urls = {}
        self.attempts = 0

    def read(self, url: str, *, normalize_size: bool = False, layout: str = 'column') -> tuple:
        if layout not in ('column', 'poster', 'schedule'):
            raise ValueError('지원하지 않는 OCR 레이아웃')
        url_key = (url, normalize_size, layout)
        if url_key in self.urls:
            return self.urls[url_key]
        if self.attempts >= 80:
            raise ValueError('한 회차 포스터 판독 상한 초과')
        self.attempts += 1
        host = (urlsplit(url).hostname or '').lower()
        if not url.startswith('https://') or not any(
            host == suffix or host.endswith('.' + suffix)
            for suffix in ('cdninstagram.com', 'fbcdn.net')
        ):
            raise ValueError('공식 인스타 이미지 CDN이 아닌 주소')
        # 리다이렉트를 따라 사설망/다른 업체로 요청하지 않는다.
        with httpx.stream('GET', url, timeout=25, follow_redirects=False) as response:
            response.raise_for_status()
            body = bytearray()
            for chunk in response.iter_bytes():
                body.extend(chunk)
                if len(body) > 12 * 1024 * 1024:
                    raise ValueError('포스터 용량 초과')
        key = (hashlib.sha256(body).hexdigest(), normalize_size, layout)
        if key in self.cache:
            self.urls[url_key] = self.cache[key]
            return self.cache[key]
        with Image.open(io.BytesIO(body)) as original:
            if original.width * original.height > 16_000_000:
                raise ValueError('포스터 해상도 초과')
            if layout == 'schedule':
                rows = self._schedule_rows(original.convert('L'))
                self.urls[url_key] = self.cache[key] = rows
                return rows
            if normalize_size:
                original.thumbnail((700, 700), Image.Resampling.BICUBIC)
            image = ImageOps.autocontrast(original.convert('L'))
            if normalize_size:
                image = image.resize((image.width * 2, image.height * 2), Image.Resampling.LANCZOS)
            # 작은 글씨의 '원'이 축소 시 다른 문자로 읽힌 실측이 있어 원본 해상도 유지.
            buffer = io.BytesIO()
            image.save(buffer, format='PNG')
        modes = ('3', '11') if layout == 'poster' else ('6', '4')
        self.urls[url_key] = self.cache[key] = self._read_pair(buffer.getvalue(), modes)
        return self.cache[key]

    @staticmethod
    def _read_pair(png, modes):
        texts = []
        for mode in modes:
            result = subprocess.run(
                ['tesseract', 'stdin', 'stdout', '-l', 'kor+eng', '--psm', mode],
                input=png, capture_output=True, timeout=30, check=True,
            )
            texts.append(result.stdout.decode('utf-8'))
        return tuple(texts)

    def _schedule_rows(self, image):
        """연숲 세로 일정표. 밝은 행을 먼저 나눠 서로 다른 회차의 열이 섞이지 않게 한다."""
        w, h = image.size
        if not 0.78 <= w / h <= 0.82:
            return ()
        bands = []
        for y in range(h):
            if image.getpixel((round(w * .091), y)) <= 215:
                continue
            if not bands or y != bands[-1][1] + 1:
                bands.append([y, y])
            bands[-1][1] = y
        bands = [(a, b) for a, b in bands if b - a > h * .05]
        if not 2 <= len(bands) <= 10 or any(b - a > h * .11 for a, b in bands):
            return ()

        def cell(left, right, radius):
            # 원본 양식 너비 2176 기준 날짜·시각·장소·마감 도장·연령 칸
            dx = w / 2176
            crop = image.crop((round(left * dx), y - round(radius * dx),
                               round(right * dx), y + round(radius * dx)))
            if crop.getextrema()[0] > 210:
                return ''
            buf = io.BytesIO()
            crop.save(buf, format='PNG')
            a, b = (''.join(t.split()) for t in self._read_pair(buf.getvalue(), ('6', '7')))
            return a if a == b else None

        rows = []
        for a, b in bands:
            y = (a + b + 1) // 2
            rows.append((cell(196, 403, 76), cell(605, 794, 76), cell(849, 1066, 76),
                         cell(1092, 1211, 34), cell(1260, 1980, 78)))
        return tuple(rows)
