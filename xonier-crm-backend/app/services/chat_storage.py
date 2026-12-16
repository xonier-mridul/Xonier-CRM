"""Private, tenant-scoped chat file storage.

Supports built-in MongoDB GridFS storage out of the box (photos, videos, audio,
PDFs, Office docs, archives, text/CSV) with HTTP Range streaming for media
previews, and seamlessly uses S3 + ClamAV when CHAT_S3_BUCKET & CHAT_CLAMAV_HOST
are configured.
"""
import asyncio
import mimetypes
import re
import struct
from datetime import timedelta
from functools import lru_cache
from pathlib import PurePosixPath
from urllib.parse import quote

from bson import ObjectId
from fastapi.responses import RedirectResponse, StreamingResponse
from motor.motor_asyncio import AsyncIOMotorGridFSBucket
from pymongo import ReturnDocument

from app.core.config import get_setting
from app.services.chat_policy import now, oid, public
from app.utils.custom_exception import AppException

GRIDFS_BUCKET = "chat_uploads"
CHUNK_SIZE = 64 * 1024

BLOCKED_EXTENSIONS = {
    ".exe", ".bat", ".cmd", ".com", ".msi", ".scr", ".vbs", ".vbe",
    ".js", ".jse", ".mjs", ".ps1", ".psm1", ".sh", ".bash", ".zsh",
    ".dll", ".so", ".dylib", ".jar", ".app", ".dmg", ".pkg", ".deb", ".rpm",
    ".html", ".htm", ".xhtml", ".svg", ".svgz", ".swf",
}

EXTENSION_MIME_MAP = {
    # Images
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".avif": "image/avif",
    ".bmp": "image/bmp",
    ".heic": "image/heic",
    ".heif": "image/heif",
    # Video
    ".mp4": "video/mp4",
    ".m4v": "video/mp4",
    ".webm": "video/webm",
    ".mov": "video/quicktime",
    ".mkv": "video/x-matroska",
    ".ogv": "video/ogg",
    # Audio
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".oga": "audio/ogg",
    ".weba": "audio/webm",
    ".aac": "audio/aac",
    ".flac": "audio/flac",
    # Documents & Office
    ".pdf": "application/pdf",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".ppt": "application/vnd.ms-powerpoint",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".odt": "application/vnd.oasis.opendocument.text",
    ".ods": "application/vnd.oasis.opendocument.spreadsheet",
    ".odp": "application/vnd.oasis.opendocument.presentation",
    ".rtf": "application/rtf",
    # Text & Data
    ".txt": "text/plain",
    ".csv": "text/csv",
    ".md": "text/markdown",
    ".json": "application/json",
    ".xml": "application/xml",
    ".log": "text/plain",
    # Archives
    ".zip": "application/zip",
    ".rar": "application/vnd.rar",
    ".7z": "application/x-7z-compressed",
    ".tar": "application/x-tar",
    ".gz": "application/gzip",
}

ALLOWED_CONTENT_TYPES = set(EXTENSION_MIME_MAP.values()) | {
    "application/x-zip-compressed",
    "application/x-rar-compressed",
    "text/x-markdown",
    "audio/x-wav",
    "audio/x-m4a",
}

# Only safe media & PDF types may render inline; everything else forces download.
INLINE_SAFE_TYPES = {
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
    "image/avif",
    "image/bmp",
    "video/mp4",
    "video/webm",
    "video/quicktime",
    "video/ogg",
    "audio/mpeg",
    "audio/mp4",
    "audio/x-m4a",
    "audio/wav",
    "audio/x-wav",
    "audio/ogg",
    "audio/webm",
    "audio/aac",
    "audio/flac",
    "application/pdf",
}

_RANGE_RE = re.compile(r"^bytes=(\d*)-(\d*)$")


def s3_configured() -> bool:
    s = get_setting()
    return bool(s.CHAT_S3_BUCKET and s.CHAT_CLAMAV_HOST)


def storage_configured() -> bool:
    # Built-in MongoDB GridFS storage is always available; S3 + ClamAV is used when configured.
    return True


def storage_mode() -> str:
    return "s3" if s3_configured() else "gridfs"


def sanitize_filename(raw_name: str) -> str:
    filename = PurePosixPath((raw_name or "").replace("\\", "/")).name
    filename = "".join(c for c in filename if ord(c) >= 32 and c != "\x7f").strip()
    if not filename:
        raise AppException(400, "Invalid filename")
    return filename[:180]


def resolve_content_type(filename: str, raw_content_type: str | None) -> str:
    ext = PurePosixPath(filename).suffix.lower()
    if ext in BLOCKED_EXTENSIONS:
        raise AppException(400, f"File type '{ext}' is not allowed for security reasons")

    ct = (raw_content_type or "").split(";")[0].strip().lower()
    if not ct or ct == "application/octet-stream":
        ct = EXTENSION_MIME_MAP.get(ext) or (mimetypes.guess_type(filename)[0] or "").lower()

    if ct not in ALLOWED_CONTENT_TYPES:
        # Fallback to extension map if browser sent a non-standard alias (e.g. image/jpg)
        mapped = EXTENSION_MIME_MAP.get(ext)
        if mapped:
            ct = mapped
        else:
            raise AppException(
                400,
                "Unsupported file type. Allowed: photos, videos, audio, PDFs, Office docs, text/CSV, and archives.",
            )
    return ct


def _content_disposition(filename: str, inline: bool) -> str:
    disp = "inline" if inline else "attachment"
    ascii_name = "".join(c if 32 <= ord(c) < 127 and c not in '"\\' else "_" for c in filename) or "file"
    utf8_name = quote(filename, safe="")
    return f'{disp}; filename="{ascii_name}"; filename*=UTF-8\'\'{utf8_name}'


@lru_cache(maxsize=1)
def s3_client():
    import boto3
    from botocore.config import Config
    return boto3.client(
        "s3",
        region_name=get_setting().CHAT_S3_REGION,
        config=Config(connect_timeout=5, read_timeout=30, retries={"max_attempts": 2, "mode": "standard"}),
    )


async def upload_direct(service, conversation_id: str, upload_file):
    """Direct multipart upload stored in MongoDB GridFS (used when S3+ClamAV isn't configured)."""
    await service.conversation(conversation_id)
    s = get_setting()
    max_bytes = s.CHAT_MAX_FILE_BYTES
    filename = sanitize_filename(upload_file.filename or "file")
    content_type = resolve_content_type(filename, upload_file.content_type)

    bucket = AsyncIOMotorGridFSBucket(service.db, bucket_name=GRIDFS_BUCKET)
    grid_in = bucket.open_upload_stream(
        filename,
        metadata={
            "companyId": service.company,
            "conversationId": conversation_id,
            "uploaderId": service.uid,
            "contentType": content_type,
        },
    )
    total_size = 0
    try:
        while True:
            chunk = await upload_file.read(CHUNK_SIZE)
            if not chunk:
                break
            total_size += len(chunk)
            if total_size > max_bytes:
                await grid_in.abort()
                raise AppException(400, f"File exceeds the {max_bytes // 1024 // 1024} MB limit")
            await grid_in.write(chunk)
        if total_size == 0:
            await grid_in.abort()
            raise AppException(400, "Cannot upload an empty file")
        await grid_in.close()
    except AppException:
        raise
    except Exception:
        try:
            await grid_in.abort()
        except Exception:
            pass
        raise AppException(500, "Failed to save uploaded file")
    finally:
        await upload_file.close()

    file_id = ObjectId()
    doc = {
        "_id": file_id,
        "companyId": service.company,
        "conversationId": conversation_id,
        "uploaderId": service.uid,
        "name": filename,
        "size": total_size,
        "contentType": content_type,
        "storageBackend": "gridfs",
        "gridfsId": grid_in._id,
        "state": "ready",
        "createdAt": now(),
        "messageId": None,
    }
    await service.db.chat_files.insert_one(doc)
    return public(doc)


async def _load_authorized_file(service, conversation_id: str, file_id: str):
    await service.conversation(conversation_id)
    file = await service.db.chat_files.find_one(service.scope(_id=oid(file_id), conversationId=conversation_id))
    if not file or (file["uploaderId"] != service.uid and not file.get("messageId")):
        raise AppException(404, "File not found")
    if file.get("messageId"):
        message = await service.db.chat_messages.find_one(
            service.scope(_id=oid(file["messageId"]), deletedAt=None)
        )
        if not message:
            raise AppException(404, "File not found")
    if file["state"] != "ready":
        raise AppException(409, "File is still scanning or was rejected")
    return file


async def stream_content(service, conversation_id: str, file_id: str, request, force_download: bool = False):
    """Stream an authorized chat file inline (for safe media/PDFs) or as an attachment, with HTTP Range support."""
    file = await _load_authorized_file(service, conversation_id, file_id)

    if file.get("storageBackend") != "gridfs":
        # S3-backed file: redirect to a short-lived presigned URL
        allow_inline = (not force_download) and (file["contentType"] in INLINE_SAFE_TYPES)
        client = await asyncio.to_thread(s3_client)
        url = await asyncio.to_thread(
            client.generate_presigned_url,
            "get_object",
            Params={
                "Bucket": get_setting().CHAT_S3_BUCKET,
                "Key": file["sealedKey"],
                "ResponseContentDisposition": _content_disposition(file["name"], inline=allow_inline),
                "ResponseContentType": file["contentType"] if allow_inline else "application/octet-stream",
            },
            ExpiresIn=120,
        )
        return RedirectResponse(url=url, status_code=307)

    bucket = AsyncIOMotorGridFSBucket(service.db, bucket_name=GRIDFS_BUCKET)
    try:
        grid_out = await bucket.open_download_stream(file["gridfsId"])
    except Exception:
        raise AppException(404, "File content not found")

    total_size = grid_out.length
    allow_inline = (not force_download) and (file["contentType"] in INLINE_SAFE_TYPES)
    headers = {
        "Content-Disposition": _content_disposition(file["name"], inline=allow_inline),
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
    }
    media_type = file["contentType"] if allow_inline else "application/octet-stream"

    range_header = request.headers.get("range")
    if range_header and total_size > 0:
        match = _RANGE_RE.match(range_header.strip())
        if match:
            start_s, end_s = match.groups()
            if start_s == "" and end_s != "":
                suffix = int(end_s)
                start = max(0, total_size - suffix)
                end = total_size - 1
            else:
                start = int(start_s) if start_s else 0
                end = int(end_s) if end_s else total_size - 1
            if start >= total_size or start > end:
                raise AppException(416, "Requested range not satisfiable")
            end = min(end, total_size - 1)
            length = end - start + 1
            headers["Content-Range"] = f"bytes {start}-{end}/{total_size}"
            headers["Content-Length"] = str(length)

            async def range_iterator():
                grid_out.seek(start)
                remaining = length
                while remaining > 0:
                    data = await grid_out.read(min(CHUNK_SIZE, remaining))
                    if not data:
                        break
                    remaining -= len(data)
                    yield data

            return StreamingResponse(range_iterator(), status_code=206, media_type=media_type, headers=headers)

    headers["Content-Length"] = str(total_size)

    async def full_iterator():
        while True:
            data = await grid_out.read(CHUNK_SIZE)
            if not data:
                break
            yield data

    return StreamingResponse(full_iterator(), status_code=200, media_type=media_type, headers=headers)


async def create_upload(service, conversation_id, command):
    await service.conversation(conversation_id)
    s = get_setting()
    if not s3_configured():
        raise AppException(400, "Use multipart upload endpoint /files/upload for direct storage")
    if command.size > s.CHAT_MAX_FILE_BYTES:
        raise AppException(400, f"File exceeds the {s.CHAT_MAX_FILE_BYTES // 1024 // 1024} MB limit")
    filename = sanitize_filename(command.name)
    content_type = resolve_content_type(filename, command.contentType)
    file_id = ObjectId()
    key = f"chat/quarantine/{service.company}/{file_id}"
    # The only object the upload credential can write is this unique quarantine key.
    client = await asyncio.to_thread(s3_client)
    post = await asyncio.to_thread(
        client.generate_presigned_post,
        Bucket=s.CHAT_S3_BUCKET,
        Key=key,
        Fields={"Content-Type": content_type},
        Conditions=[{"Content-Type": content_type}, ["content-length-range", command.size, command.size]],
        ExpiresIn=300,
    )
    file = {
        "_id": file_id,
        "companyId": service.company,
        "conversationId": conversation_id,
        "uploaderId": service.uid,
        "name": filename,
        "size": command.size,
        "contentType": content_type,
        "storageBackend": "s3",
        "storageKey": key,
        "sealedKey": f"chat/files/{service.company}/{file_id}",
        "state": "uploading",
        "createdAt": now(),
        "messageId": None,
        "scanLease": now(),
        "attempts": 0,
    }
    await service.db.chat_files.insert_one(file)
    return {"file": public(file), "upload": post}


async def complete_upload(service, conversation_id, file_id):
    await service.conversation(conversation_id)
    file = await service.db.chat_files.find_one(
        service.scope(_id=oid(file_id), conversationId=conversation_id, uploaderId=service.uid)
    )
    if not file:
        raise AppException(404, "File not found")
    if file["state"] != "uploading":
        return public(file)
    try:
        client = await asyncio.to_thread(s3_client)
        head = await asyncio.to_thread(client.head_object, Bucket=get_setting().CHAT_S3_BUCKET, Key=file["storageKey"])
    except Exception:
        raise AppException(400, "Upload has not completed; please retry")
    if head["ContentLength"] != file["size"] or head["ContentType"] != file["contentType"]:
        raise AppException(400, "Uploaded file does not match the approved size/type")
    await service.db.chat_files.update_one(
        service.scope(_id=file["_id"], state="uploading"),
        {"$set": {"state": "scanning", "scanLease": now()}},
    )
    file["state"] = "scanning"
    return public(file)


async def download(service, conversation_id, file_id):
    file = await _load_authorized_file(service, conversation_id, file_id)
    if file.get("storageBackend") == "gridfs":
        return {"url": f"/chat/conversations/{conversation_id}/files/{file_id}/content?download=1", "relative": True}
    # attachment disposition avoids executing user-controlled documents in our origin.
    client = await asyncio.to_thread(s3_client)
    url = await asyncio.to_thread(
        client.generate_presigned_url,
        "get_object",
        Params={
            "Bucket": get_setting().CHAT_S3_BUCKET,
            "Key": file["sealedKey"],
            "ResponseContentDisposition": _content_disposition(file["name"], inline=False),
            "ResponseContentType": "application/octet-stream",
        },
        ExpiresIn=60,
    )
    return {"url": url, "relative": False}


async def scan_bytes(data):
    s = get_setting()
    reader, writer = await asyncio.wait_for(asyncio.open_connection(s.CHAT_CLAMAV_HOST, s.CHAT_CLAMAV_PORT), timeout=10)
    try:
        writer.write(b"zINSTREAM\0")
        for offset in range(0, len(data), 65536):
            chunk = data[offset:offset + 65536]
            writer.write(struct.pack("!I", len(chunk)) + chunk)
            await writer.drain()
        writer.write(struct.pack("!I", 0))
        await writer.drain()
        result = await asyncio.wait_for(reader.readuntil(b"\0"), timeout=90)
        if b"FOUND" in result:
            return False
        if result.rstrip(b"\0\n").endswith(b"OK"):
            return True
        raise RuntimeError("Scanner did not return a clean result")
    finally:
        writer.close()
        await writer.wait_closed()


async def scan_one(db):
    if not s3_configured():
        return
    file = await db.chat_files.find_one_and_update(
        {"state": "scanning", "scanLease": {"$lte": now()}},
        {"$set": {"scanLease": now() + timedelta(minutes=3)}, "$inc": {"attempts": 1}},
        return_document=ReturnDocument.AFTER,
    )
    if not file:
        return
    s = get_setting()
    try:
        client = await asyncio.to_thread(s3_client)

        def read_object():
            obj = client.get_object(Bucket=s.CHAT_S3_BUCKET, Key=file["storageKey"])
            try:
                data = obj["Body"].read(s.CHAT_MAX_FILE_BYTES + 1)
                return data
            finally:
                obj["Body"].close()

        data = await asyncio.to_thread(read_object)
        clean = len(data) == file["size"] and len(data) <= s.CHAT_MAX_FILE_BYTES and await scan_bytes(data)
        if clean:
            # Upload URL may still be valid: store the EXACT bytes scanned under a different key.
            await asyncio.to_thread(
                client.put_object,
                Bucket=s.CHAT_S3_BUCKET,
                Key=file["sealedKey"],
                Body=data,
                ContentType=file["contentType"],
            )
        await asyncio.to_thread(client.delete_object, Bucket=s.CHAT_S3_BUCKET, Key=file["storageKey"])
        await db.chat_files.update_one(
            {"_id": file["_id"]},
            {"$set": {"state": "ready" if clean else "rejected", "scannedAt": now()}},
        )
    except Exception:
        # Fail closed. No download is permitted without a clean verdict.
        await db.chat_files.update_one(
            {"_id": file["_id"]},
            {
                "$set": {
                    "state": "rejected" if file["attempts"] >= 5 else "scanning",
                    "scanLease": now() + timedelta(seconds=min(300, 10 * 2 ** file["attempts"])),
                }
            },
        )
