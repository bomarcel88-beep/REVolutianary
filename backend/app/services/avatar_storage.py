"""Validated image processing with a local storage backend."""

from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from uuid import uuid4
import warnings

from fastapi import HTTPException, UploadFile
from PIL import Image, UnidentifiedImageError

from app.core.config import settings

MAX_AVATAR_BYTES = 5 * 1024 * 1024
MAX_DIMENSION = 4096
ALLOWED_FORMATS = {"JPEG": "jpg", "PNG": "png", "WEBP": "webp"}


@dataclass(frozen=True)
class StoredAvatar:
    key: str
    media_type: str


class AvatarStorage:
    """Storage boundary; local implementation can be replaced by object storage."""

    def __init__(self, root: Path | None = None):
        self.root = (root or settings.upload_dir) / "avatars"

    def save(self, data: bytes, suffix: str) -> str:
        self.root.mkdir(parents=True, exist_ok=True)
        key = f"{uuid4().hex}.{suffix}"
        path = self.root / key
        temporary = path.with_suffix(path.suffix + ".tmp")
        temporary.write_bytes(data)
        temporary.replace(path)
        return key

    def read(self, key: str) -> Path | None:
        if Path(key).name != key:
            return None
        path = self.root / key
        return path if path.is_file() else None

    def delete(self, key: str | None) -> None:
        if key and Path(key).name == key:
            (self.root / key).unlink(missing_ok=True)


def _process_image(raw: bytes) -> tuple[bytes, str, str]:
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(BytesIO(raw)) as image:
                if image.format not in ALLOWED_FORMATS:
                    raise HTTPException(422, "Avatar must be a JPEG, PNG, or WebP image")
                image.verify()
            with Image.open(BytesIO(raw)) as image:
                if image.width > MAX_DIMENSION or image.height > MAX_DIMENSION:
                    raise HTTPException(422, "Avatar dimensions must not exceed 4096 by 4096 pixels")
                fmt = image.format
                image = image.convert("RGB") if fmt == "JPEG" else image.convert("RGBA")
                out = BytesIO()
                save_options = {"optimize": True} if fmt in {"JPEG", "PNG"} else {}
                image.save(out, format=fmt, **save_options)
                return out.getvalue(), ALLOWED_FORMATS[fmt], f"image/{'jpeg' if fmt == 'JPEG' else fmt.lower()}"
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise HTTPException(422, "Uploaded file is not a valid image") from exc
    except (Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
        raise HTTPException(422, "Avatar image dimensions are unsafe") from exc


async def store_avatar(upload: UploadFile, storage: AvatarStorage) -> StoredAvatar:
    chunks = bytearray()
    while True:
        chunk = await upload.read(64 * 1024)
        if not chunk:
            break
        chunks.extend(chunk)
        if len(chunks) > MAX_AVATAR_BYTES:
            raise HTTPException(413, "Avatar must be 5 MB or smaller")
    encoded, suffix, media_type = _process_image(bytes(chunks))
    return StoredAvatar(storage.save(encoded, suffix), media_type)
