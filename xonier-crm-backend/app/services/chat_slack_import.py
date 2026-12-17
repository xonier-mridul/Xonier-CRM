"""One-time / incremental Slack API importer for Team Chat.

Security & tenancy guarantees:
- Slack token is used strictly in-memory for the duration of the HTTP request and NEVER persisted.
- All created conversations, messages, and GridFS files are strictly scoped to the caller's companyId.
- Re-running import for the same Slack channel is idempotent (reuses the conversation by slackChannelId
  and deduplicates messages via deterministic uuid5 clientId).
"""
from __future__ import annotations

import asyncio
import html
import mimetypes
import re
from datetime import datetime, timezone
from pathlib import PurePosixPath
from uuid import NAMESPACE_URL, uuid5

import httpx
from bson import ObjectId
from motor.motor_asyncio import AsyncIOMotorGridFSBucket
from pymongo import ReturnDocument

from app.services.chat_policy import now


def dm_key(member_ids: list[str]) -> str:
    return ":".join(sorted(set(member_ids)))
from app.services.chat_storage import BLOCKED_EXTENSIONS, EXTENSION_MIME_MAP, GRIDFS_BUCKET
from app.utils.custom_exception import AppException

SLACK_API = "https://slack.com/api"
MAX_IMPORT_FILE_BYTES = 15 * 1024 * 1024  # 15 MB per imported Slack file

SLACK_EMOJI_MAP = {
    "+1": "👍", "thumbsup": "👍", "-1": "👎", "thumbsdown": "👎",
    "heart": "❤️", "red_heart": "❤️", "joy": "😂", "laughing": "😆",
    "tada": "🎉", "eyes": "👀", "white_check_mark": "✅", "heavy_check_mark": "✅",
    "fire": "🔥", "raised_hands": "🙌", "clap": "👏", "100": "💯",
    "rocket": "🚀", "pray": "🙏", "smile": "😊", "grinning": "😀",
    "thinking_face": "🤔", "sunglasses": "😎", "party_popper": "🎉",
    "ok_hand": "👌", "wave": "👋", "sparkles": "✨", "bulb": "💡",
    "warning": "⚠️", "x": "❌", "pushpin": "📌", "memo": "📝",
}


def _slack_ts_to_dt(ts: str | None) -> datetime:
    try:
        return datetime.fromtimestamp(float(ts or "0"), tz=timezone.utc)
    except Exception:
        return now()


def _format_slack_text(raw: str, slack_users: dict[str, dict]) -> str:
    if not raw:
        return ""
    text = raw

    # Replace user mentions <@U12345> or <@U12345|name>
    def repl_user(match: re.Match) -> str:
        uid = match.group(1)
        fallback = match.group(2)
        u = slack_users.get(uid)
        name = (u.get("name") if u else None) or fallback or "user"
        return f"@{name}"

    text = re.sub(r"<@([A-Z0-9]+)(?:\|([^>]+))?>", repl_user, text)
    # Replace special broadcasts <!here>, <!channel>, <!everyone>
    text = re.sub(r"<!(here|channel|everyone)(?:\|[^>]+)?>", lambda m: f"@{m.group(1)}", text)
    # Replace mailto links <mailto:a@b.com|a@b.com>
    text = re.sub(r"<mailto:([^|>]+)(?:\|[^>]+)?>", r"\1", text)
    # Replace URL links <https://example.com|label> -> https://example.com
    text = re.sub(r"<(https?://[^|>]+)(?:\|[^>]+)?>", r"\1", text)
    # Replace channel refs <#C12345|general> -> #general
    text = re.sub(r"<#[A-Z0-9]+\|([^>]+)>", r"#\1", text)
    return html.unescape(text).strip()


async def _slack_get(client: httpx.AsyncClient, method: str, params: dict | None = None) -> dict:
    resp = await client.get(f"{SLACK_API}/{method}", params=params or {})
    if resp.status_code == 429:
        retry_after = min(int(resp.headers.get("Retry-After", "2")), 5)
        await asyncio.sleep(retry_after)
        resp = await client.get(f"{SLACK_API}/{method}", params=params or {})
    if resp.status_code != 200:
        raise AppException(502, f"Slack API HTTP {resp.status_code} on {method}")
    data = resp.json()
    if not data.get("ok"):
        err = data.get("error", "unknown_error")
        if err in ("invalid_auth", "token_revoked", "not_authed", "account_inactive"):
            raise AppException(401, f"Slack token invalid or expired ({err})")
        if err == "missing_scope":
            needed = data.get("needed", "")
            raise AppException(400, f"Slack token missing required scope: {needed}")
        raise AppException(400, f"Slack error on {method}: {err}")
    return data


async def _fetch_slack_users(client: httpx.AsyncClient) -> dict[str, dict]:
    users: dict[str, dict] = {}
    cursor = ""
    for _ in range(10):
        params = {"limit": 200}
        if cursor:
            params["cursor"] = cursor
        data = await _slack_get(client, "users.list", params)
        for u in data.get("members") or []:
            profile = u.get("profile") or {}
            display = (
                profile.get("real_name_normalized")
                or profile.get("real_name")
                or profile.get("display_name_normalized")
                or u.get("real_name")
                or u.get("name")
                or "Slack User"
            )
            users[u["id"]] = {
                "id": u["id"],
                "name": display.strip(),
                "email": (profile.get("email") or "").strip().lower(),
                "isBot": bool(u.get("is_bot") or u["id"] == "USLACKBOT"),
            }
        cursor = (data.get("response_metadata") or {}).get("next_cursor") or ""
        if not cursor:
            break
    return users


async def _crm_user_maps(service) -> tuple[dict[str, dict], dict[str, dict]]:
    """Returns (by_email, by_id) maps for active users in the caller's company."""
    docs = await service.db.users.find(
        {"companyId": service.company, "deletedAt": None},
        {"firstName": 1, "lastName": 1, "email": 1},
    ).limit(500).to_list(500)
    by_email: dict[str, dict] = {}
    by_id: dict[str, dict] = {}
    for d in docs:
        uid = str(d["_id"])
        full = f"{d.get('firstName', '')} {d.get('lastName', '')}".strip() or d.get("email", "Teammate")
        entry = {"id": uid, "name": full, "email": (d.get("email") or "").strip().lower()}
        by_id[uid] = entry
        if entry["email"]:
            by_email[entry["email"]] = entry
    return by_email, by_id


async def _fetch_all_conversations(client: httpx.AsyncClient, slack_users: dict[str, dict], self_slack_id: str) -> list[dict]:
    types_to_try = ["public_channel,private_channel,mpim,im", "public_channel,private_channel", "public_channel"]
    raw_convs: list[dict] = []
    last_err: Exception | None = None
    for conv_types in types_to_try:
        try:
            raw_convs = []
            cursor = ""
            for _ in range(10):
                params = {"types": conv_types, "exclude_archived": "false", "limit": 200}
                if cursor:
                    params["cursor"] = cursor
                data = await _slack_get(client, "conversations.list", params)
                raw_convs.extend(data.get("channels") or [])
                cursor = (data.get("response_metadata") or {}).get("next_cursor") or ""
                if not cursor:
                    break
            last_err = None
            break
        except AppException as exc:
            last_err = exc
            if "missing required scope" in str(exc.detail or exc):
                continue
            raise
    if last_err and not raw_convs:
        raise last_err

    items: list[dict] = []
    for c in raw_convs:
        is_im = bool(c.get("is_im"))
        is_mpim = bool(c.get("is_mpim"))
        is_private = bool(c.get("is_private"))
        if is_im:
            peer_id = c.get("user") or ""
            peer = slack_users.get(peer_id)
            if peer and peer.get("isBot"):
                continue
            name = f"{peer['name']} (you)" if peer_id == self_slack_id and peer else (peer["name"] if peer else "Direct message")
            kind = "dm"
        elif is_mpim:
            raw_name = (c.get("name") or "Group chat").replace("mpdm-", "").replace("--", ", ")
            raw_name = re.sub(r"-\d+$", "", raw_name)
            name = raw_name[:80]
            kind = "group"
        else:
            name = (c.get("name") or "channel")[:80]
            kind = "channel"

        items.append({
            "id": c["id"],
            "name": name,
            "kind": kind,
            "isPrivate": is_private or is_im or is_mpim,
            "isArchived": bool(c.get("is_archived")),
            "numMembers": int(c.get("num_members") or (2 if is_im else 0)),
            "topic": ((c.get("purpose") or {}).get("value") or (c.get("topic") or {}).get("value") or "")[:200],
            "imUserId": c.get("user") if is_im else None,
        })
    return items


async def preview_slack_workspace(service, token: str) -> dict:
    headers = {"Authorization": f"Bearer {token.strip()}"}
    async with httpx.AsyncClient(headers=headers, timeout=25.0) as client:
        auth = await _slack_get(client, "auth.test")
        slack_users = await _fetch_slack_users(client)
        crm_by_email, _ = await _crm_user_maps(service)
        channels = await _fetch_all_conversations(client, slack_users, auth.get("user_id") or "")

    existing = await service.db.chat_conversations.find(
        service.scope(slackChannelId={"$in": [c["id"] for c in channels]}),
        {"slackChannelId": 1},
    ).to_list(len(channels) or 1)
    imported_ids = {d.get("slackChannelId") for d in existing}

    matched_users = sum(1 for u in slack_users.values() if not u["isBot"] and u["email"] and u["email"] in crm_by_email)
    human_users = sum(1 for u in slack_users.values() if not u["isBot"])

    for c in channels:
        c["alreadyImported"] = c["id"] in imported_ids

    channels.sort(key=lambda c: (0 if c["kind"] == "channel" else 1 if c["kind"] == "group" else 2, c["name"].lower()))
    return {
        "workspace": {
            "team": auth.get("team") or "Slack Workspace",
            "user": auth.get("user") or "",
            "teamId": auth.get("team_id") or "",
        },
        "userStats": {
            "totalSlackUsers": human_users,
            "matchedCrmUsers": matched_users,
        },
        "channels": channels,
    }


async def _import_slack_file(
    service,
    client: httpx.AsyncClient,
    conversation_id: str,
    uploader_id: str,
    file_obj: dict,
) -> dict | None:
    url = file_obj.get("url_private_download") or file_obj.get("url_private")
    if not url:
        return None
    raw_name = (file_obj.get("name") or file_obj.get("title") or "attachment").strip()
    filename = PurePosixPath(raw_name).name[:180] or "attachment"
    ext = PurePosixPath(filename).suffix.lower()
    if ext in BLOCKED_EXTENSIONS:
        return None
    size_hint = int(file_obj.get("size") or 0)
    if size_hint > MAX_IMPORT_FILE_BYTES:
        return None

    try:
        resp = await client.get(url, follow_redirects=True)
        if resp.status_code != 200 or not resp.content:
            return None
        content = resp.content
        if len(content) > MAX_IMPORT_FILE_BYTES:
            return None
    except Exception:
        return None

    content_type = (
        file_obj.get("mimetype")
        or EXTENSION_MIME_MAP.get(ext)
        or mimetypes.guess_type(filename)[0]
        or "application/octet-stream"
    )
    bucket = AsyncIOMotorGridFSBucket(service.db, bucket_name=GRIDFS_BUCKET)
    grid_in = bucket.open_upload_stream(
        filename,
        metadata={
            "companyId": service.company,
            "conversationId": conversation_id,
            "uploaderId": uploader_id,
            "contentType": content_type,
        },
    )
    await grid_in.write(content)
    await grid_in.close()

    file_id = ObjectId()
    file_doc = {
        "_id": file_id,
        "companyId": service.company,
        "conversationId": conversation_id,
        "uploaderId": uploader_id,
        "name": filename,
        "size": len(content),
        "contentType": content_type,
        "storageBackend": "gridfs",
        "gridfsId": str(grid_in._id),
        "state": "ready",
        "messageId": None,
        "createdAt": now(),
    }
    await service.db.chat_files.insert_one(file_doc)
    return {"id": str(file_id), "name": filename, "size": len(content), "contentType": content_type}


async def _fetch_history(client: httpx.AsyncClient, channel_id: str, max_messages: int) -> list[dict]:
    msgs: list[dict] = []
    cursor = ""
    while len(msgs) < max_messages:
        params = {"channel": channel_id, "limit": min(200, max_messages - len(msgs))}
        if cursor:
            params["cursor"] = cursor
        data = await _slack_get(client, "conversations.history", params)
        batch = data.get("messages") or []
        msgs.extend(batch)
        cursor = (data.get("response_metadata") or {}).get("next_cursor") or ""
        if not cursor or not batch:
            break
    # Reverse to chronological (oldest first)
    msgs.reverse()
    return msgs


async def _fetch_replies(client: httpx.AsyncClient, channel_id: str, thread_ts: str) -> list[dict]:
    try:
        data = await _slack_get(client, "conversations.replies", {"channel": channel_id, "ts": thread_ts, "limit": 200})
        items = data.get("messages") or []
        return [m for m in items if m.get("ts") != thread_ts]
    except Exception:
        return []


async def import_slack_channels(
    service,
    token: str,
    channel_ids: list[str],
    include_files: bool = True,
    max_messages_per_channel: int = 500,
) -> dict:
    headers = {"Authorization": f"Bearer {token.strip()}"}
    imported_channels = 0
    imported_messages = 0
    imported_replies = 0
    imported_files = 0
    skipped_duplicates = 0
    errors: list[str] = []

    async with httpx.AsyncClient(headers=headers, timeout=40.0) as client:
        auth = await _slack_get(client, "auth.test")
        self_slack_id = auth.get("user_id") or ""
        slack_users = await _fetch_slack_users(client)
        crm_by_email, crm_by_id = await _crm_user_maps(service)
        all_channels = await _fetch_all_conversations(client, slack_users, self_slack_id)
        channel_lookup = {c["id"]: c for c in all_channels}

        def map_sender(slack_uid: str | None, fallback_name: str = "Slack User") -> tuple[str, str]:
            su = slack_users.get(slack_uid or "")
            if su and su.get("email") and su["email"] in crm_by_email:
                crm_u = crm_by_email[su["email"]]
                return crm_u["id"], crm_u["name"]
            if slack_uid == self_slack_id:
                return service.uid, service.actor["name"]
            name = (su.get("name") if su else None) or fallback_name
            return f"slack:{slack_uid or 'unknown'}", name

        for slack_cid in channel_ids:
            meta = channel_lookup.get(slack_cid)
            if not meta:
                errors.append(f"Channel {slack_cid} not found or inaccessible")
                continue

            try:
                # Resolve members for the conversation
                member_ids = [service.uid]
                member_names = {service.uid: service.actor["name"]}

                if meta["kind"] == "dm":
                    peer_slack_id = meta.get("imUserId")
                    if peer_slack_id and peer_slack_id != self_slack_id:
                        peer_uid, peer_name = map_sender(peer_slack_id, meta["name"])
                        if peer_uid in crm_by_id:
                            member_ids.append(peer_uid)
                            member_names[peer_uid] = peer_name
                else:
                    try:
                        mem_resp = await _slack_get(client, "conversations.members", {"channel": slack_cid, "limit": 200})
                        for suid in mem_resp.get("members") or []:
                            su = slack_users.get(suid)
                            if su and su.get("email") and su["email"] in crm_by_email:
                                crm_u = crm_by_email[su["email"]]
                                if crm_u["id"] not in member_names:
                                    member_ids.append(crm_u["id"])
                                    member_names[crm_u["id"]] = crm_u["name"]
                    except Exception:
                        pass

                member_ids = sorted(set(member_ids))

                # Find or create conversation in current company
                conv = await service.db.chat_conversations.find_one(service.scope(slackChannelId=slack_cid))
                if not conv and meta["kind"] == "dm" and len(member_ids) in (1, 2):
                    key = dm_key(member_ids)
                    conv = await service.db.chat_conversations.find_one(service.scope(dmKey=key))

                if not conv:
                    conv_kind = meta["kind"]
                    if conv_kind == "dm" and len(member_ids) == 1 and meta.get("imUserId") != self_slack_id:
                        # Peer doesn't have a CRM account yet — create a private archive channel so it doesn't collide with self-DM!
                        conv_kind = "channel"
                    conv_doc = {
                        "companyId": service.company,
                        "kind": conv_kind,
                        "name": "" if conv_kind == "dm" else meta["name"],
                        "description": meta.get("topic") or f"Imported from Slack ({meta['name']})",
                        "visibility": "private" if meta["isPrivate"] else "public",
                        "ownerId": service.uid,
                        "memberIds": member_ids,
                        "memberNames": member_names,
                        "lastSeq": 0,
                        "read": {service.uid: 0},
                        "lastMessage": None,
                        "archived": bool(meta.get("isArchived")),
                        "slackChannelId": slack_cid,
                        "createdAt": now(),
                        "updatedAt": now(),
                    }
                    if conv_kind == "dm":
                        conv_doc["dmKey"] = dm_key(member_ids)
                    res = await service.db.chat_conversations.insert_one(conv_doc)
                    conv_doc["_id"] = res.inserted_id
                    conv = conv_doc
                else:
                    # Merge any newly matched CRM members
                    merged_ids = sorted(set((conv.get("memberIds") or []) + member_ids))
                    merged_names = {**(conv.get("memberNames") or {}), **member_names}
                    await service.db.chat_conversations.update_one(
                        service.scope(_id=conv["_id"]),
                        {"$set": {"memberIds": merged_ids, "memberNames": merged_names, "slackChannelId": slack_cid}},
                    )
                    conv["memberIds"] = merged_ids
                    conv["memberNames"] = merged_names

                cid = str(conv["_id"])
                imported_channels += 1

                history = await _fetch_history(client, slack_cid, max_messages_per_channel)

                async def insert_slack_msg(raw_msg: dict, parent_id: str | None = None) -> tuple[str | None, bool]:
                    nonlocal imported_files, skipped_duplicates
                    subtype = raw_msg.get("subtype")
                    if subtype in ("channel_join", "channel_leave", "group_join", "group_leave", "channel_purpose", "channel_topic", "bot_add", "bot_remove"):
                        return None, False
                    ts = raw_msg.get("ts")
                    if not ts:
                        return None, False

                    det_client_id = str(uuid5(NAMESPACE_URL, f"slack:{slack_cid}:{ts}"))
                    existing_msg = await service.db.chat_messages.find_one(
                        service.scope(conversationId=cid, clientId=det_client_id), {"_id": 1}
                    )
                    if existing_msg:
                        skipped_duplicates += 1
                        return str(existing_msg["_id"]), False

                    sender_uid, sender_name = map_sender(
                        raw_msg.get("user") or raw_msg.get("bot_id"),
                        raw_msg.get("username") or "Slack User",
                    )
                    msg_text = _format_slack_text(raw_msg.get("text") or "", slack_users)

                    attachments: list[dict] = []
                    if include_files and raw_msg.get("files"):
                        for f_obj in (raw_msg.get("files") or [])[:5]:
                            saved = await _import_slack_file(service, client, cid, sender_uid if sender_uid in crm_by_id else service.uid, f_obj)
                            if saved:
                                attachments.append(saved)
                                imported_files += 1

                    if not msg_text and not attachments:
                        return None, False

                    reactions: dict[str, list[str]] = {}
                    for r in raw_msg.get("reactions") or []:
                        code = (r.get("name") or "").split("::")[0]
                        emoji = SLACK_EMOJI_MAP.get(code)
                        if not emoji:
                            continue
                        mapped_reactors = sorted({map_sender(ru)[0] for ru in (r.get("users") or [])})
                        if mapped_reactors:
                            reactions[emoji] = mapped_reactors

                    updated_conv = await service.db.chat_conversations.find_one_and_update(
                        service.scope(_id=conv["_id"]),
                        {"$inc": {"lastSeq": 1}},
                        return_document=ReturnDocument.AFTER,
                    )
                    seq = updated_conv["lastSeq"]
                    created_dt = _slack_ts_to_dt(ts)
                    msg_id = ObjectId()
                    msg_doc = {
                        "_id": msg_id,
                        "companyId": service.company,
                        "conversationId": cid,
                        "senderId": sender_uid,
                        "senderName": sender_name,
                        "clientId": det_client_id,
                        "text": msg_text,
                        "parentId": parent_id,
                        "attachments": attachments,
                        "seq": seq,
                        "version": 1,
                        "reactions": reactions,
                        "replyCount": 0,
                        "createdAt": created_dt,
                        "editedAt": None,
                        "deletedAt": None,
                    }
                    await service.db.chat_messages.insert_one(msg_doc)
                    if attachments:
                        await service.db.chat_files.update_many(
                            service.scope(_id={"$in": [ObjectId(a["id"]) for a in attachments]}),
                            {"$set": {"messageId": str(msg_id)}},
                        )
                    return str(msg_id), True

                last_preview_msg = None
                for raw_msg in history:
                    mid, inserted = await insert_slack_msg(raw_msg, parent_id=None)
                    if inserted:
                        imported_messages += 1
                        last_preview_msg = raw_msg
                    if mid and int(raw_msg.get("reply_count") or 0) > 0:
                        replies = await _fetch_replies(client, slack_cid, raw_msg["ts"])
                        reply_inserted_count = 0
                        for rep in replies:
                            _, rep_inserted = await insert_slack_msg(rep, parent_id=mid)
                            if rep_inserted:
                                imported_replies += 1
                                reply_inserted_count += 1
                        if reply_inserted_count > 0:
                            await service.db.chat_messages.update_one(
                                service.scope(_id=ObjectId(mid)),
                                {"$inc": {"replyCount": reply_inserted_count}},
                            )

                # Update conversation lastMessage & updatedAt from latest message in DB
                latest = await service.db.chat_messages.find_one(
                    service.scope(conversationId=cid, parentId=None, deletedAt=None),
                    sort=[("seq", -1)],
                )
                if latest:
                    atts = latest.get("attachments") or []
                    ltext = latest.get("text", "")[:140] or (f"📎 {atts[0]['name']}"[:140] if atts else "Shared a file")
                    await service.db.chat_conversations.update_one(
                        service.scope(_id=conv["_id"]),
                        {
                            "$set": {
                                "lastMessage": {"text": ltext, "senderName": latest["senderName"], "seq": latest["seq"]},
                                "updatedAt": latest["createdAt"],
                                f"read.{service.uid}": latest["seq"],
                            }
                        },
                    )
            except Exception as exc:
                errors.append(f"{meta['name']}: {getattr(exc, 'detail', None) or str(exc)}")

    return {
        "importedChannels": imported_channels,
        "importedMessages": imported_messages,
        "importedReplies": imported_replies,
        "importedFiles": imported_files,
        "skippedDuplicates": skipped_duplicates,
        "errors": errors,
    }
