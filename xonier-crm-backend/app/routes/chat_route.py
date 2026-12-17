import asyncio
import json
from contextlib import suppress

from fastapi import APIRouter, Depends, File, Query, Request, UploadFile, WebSocket, WebSocketDisconnect

from app.core.chat_runtime import Socket, chat_runtime
from app.core.config import get_setting
from app.schemas.chat_schema import (CallCreate, ConversationCreate, ConversationUpdate, FileUpload, MemberAdd,
    MessageCreate, MessageEdit, Reaction, ReadPosition, ReminderCreate, ReminderUpdate, SlackImportRequest,
    SlackPreviewRequest, UserStatusUpdate)
from app.services import chat_calls, chat_slack_import, chat_storage
from app.services.chat_auth import actor, authenticate
from app.services.chat_policy import oid, public
from app.services.chat_service import ChatService
from app.utils.custom_exception import AppException
from app.utils.custom_response import successResponse

router = APIRouter(prefix="/api/chat", tags=["Team chat"])


def service(user=Depends(actor)):
    chat_runtime.require_ready()
    return ChatService(user)


@router.get("/capabilities")
async def capabilities(user=Depends(actor)):
    s = get_setting()
    return successResponse(data={"ready": chat_runtime.ready, "reason": chat_runtime.error,
        "files": chat_storage.storage_configured(), "storageMode": chat_storage.storage_mode(),
        "calls": chat_calls.configured(),
        "maxFileBytes": s.CHAT_MAX_FILE_BYTES, "maxMembers": s.CHAT_MAX_MEMBERS,
        "maxCallParticipants": s.CHAT_MAX_CALL_PARTICIPANTS, "currentUserId": user["id"]})


@router.get("/users")
async def users(search: str = Query("", max_length=80), svc=Depends(service)):
    return successResponse(data=await svc.users(search))


@router.get("/conversations")
async def conversations(svc=Depends(service)):
    return successResponse(data=await svc.list_conversations())


@router.post("/conversations", status_code=201)
async def create(command: ConversationCreate, svc=Depends(service)):
    await chat_runtime.limit(svc.actor, "create", 20)
    return successResponse(201, data=await svc.create(command))


@router.patch("/conversations/{cid}")
async def update_conversation(cid: str, command: ConversationUpdate, svc=Depends(service)):
    await chat_runtime.limit(svc.actor, "membership", 30)
    return successResponse(data=await svc.update_conversation(cid, command))


@router.post("/status")
async def update_status(command: UserStatusUpdate, svc=Depends(service)):
    await chat_runtime.limit(svc.actor, "status", 60)
    status = await chat_runtime.set_status(svc.actor, command.emoji, command.text)
    return successResponse(data={"status": status})


@router.get("/reminders")
async def list_reminders(includeCompleted: bool = Query(False), svc=Depends(service)):
    return successResponse(data=await svc.list_reminders(include_completed=includeCompleted))


@router.post("/reminders", status_code=201)
async def create_reminder(command: ReminderCreate, svc=Depends(service)):
    await chat_runtime.limit(svc.actor, "reminders", 60)
    return successResponse(201, data=await svc.create_reminder(command))


@router.patch("/reminders/{rid}")
async def update_reminder(rid: str, command: ReminderUpdate, svc=Depends(service)):
    await chat_runtime.limit(svc.actor, "reminders", 60)
    return successResponse(data=await svc.update_reminder(rid, command))


@router.delete("/reminders/{rid}")
async def delete_reminder(rid: str, svc=Depends(service)):
    await chat_runtime.limit(svc.actor, "reminders", 60)
    return successResponse(data=await svc.delete_reminder(rid))


@router.get("/search")
async def global_search(
    q: str = Query("", max_length=100),
    scope: str = Query("all", pattern="^(all|messages|files|conversations)$"),
    svc=Depends(service),
):
    await chat_runtime.limit(svc.actor, "search", 120)
    return successResponse(data=await svc.global_search(q, scope))


@router.post("/slack/preview")
async def slack_preview(command: SlackPreviewRequest, svc=Depends(service)):
    await chat_runtime.limit(svc.actor, "slack_import", 20)
    return successResponse(data=await chat_slack_import.preview_slack_workspace(svc, command.token))


@router.post("/slack/import")
async def slack_import(command: SlackImportRequest, svc=Depends(service)):
    await chat_runtime.limit(svc.actor, "slack_import", 10)
    return successResponse(data=await chat_slack_import.import_slack_channels(
        svc,
        command.token,
        command.channelIds,
        include_files=command.includeFiles,
        max_messages_per_channel=command.maxMessagesPerChannel,
    ))


@router.get("/channels/discover")
async def discover(svc=Depends(service)):
    return successResponse(data=await svc.discover())


@router.post("/conversations/{cid}/join")
async def join_channel(cid: str, svc=Depends(service)):
    await chat_runtime.limit(svc.actor, "membership", 30)
    return successResponse(data=await svc.membership(cid, join=True))


@router.post("/conversations/{cid}/members")
async def members(cid: str, command: MemberAdd, svc=Depends(service)):
    await chat_runtime.limit(svc.actor, "membership", 30)
    return successResponse(data=await svc.membership(cid, add=command.userIds))


@router.delete("/conversations/{cid}/members/{uid}")
async def remove_member(cid: str, uid: str, svc=Depends(service)):
    await chat_runtime.limit(svc.actor, "membership", 30)
    oid(uid)
    return successResponse(data=await svc.membership(cid, remove=uid))


@router.get("/conversations/{cid}/messages")
async def messages(cid: str, before: int | None = Query(None, ge=1), after: int | None = Query(None, ge=0),
                   parentId: str | None = None, search: str = Query("", max_length=100), svc=Depends(service)):
    if before is not None and after is not None:
        raise AppException(400, "Use either before or after")
    return successResponse(data=await svc.messages(cid, before, after, parentId, search))


@router.post("/conversations/{cid}/messages", status_code=201)
async def send(cid: str, command: MessageCreate, svc=Depends(service)):
    await chat_runtime.limit(svc.actor, "send", 120)
    return successResponse(201, data=await svc.send(cid, command))


@router.patch("/conversations/{cid}/messages/{mid}")
async def edit(cid: str, mid: str, command: MessageEdit, svc=Depends(service)):
    await chat_runtime.limit(svc.actor, "edit", 60)
    return successResponse(data=await svc.change_message(cid, mid, text=command.text, version=command.version))


@router.delete("/conversations/{cid}/messages/{mid}")
async def delete(cid: str, mid: str, svc=Depends(service)):
    await chat_runtime.limit(svc.actor, "edit", 60)
    return successResponse(data=await svc.change_message(cid, mid, delete=True))


@router.post("/conversations/{cid}/messages/{mid}/reactions")
async def reaction(cid: str, mid: str, command: Reaction, svc=Depends(service)):
    await chat_runtime.limit(svc.actor, "reactions", 120)
    return successResponse(data=await svc.change_message(cid, mid, emoji=command.emoji))


@router.post("/conversations/{cid}/messages/{mid}/pin")
async def toggle_pin(cid: str, mid: str, svc=Depends(service)):
    await chat_runtime.limit(svc.actor, "pin", 60)
    return successResponse(data=await svc.change_message(cid, mid, toggle_pin=True))


@router.get("/conversations/{cid}/pinned")
async def pinned_messages(cid: str, svc=Depends(service)):
    return successResponse(data=await svc.list_pinned(cid))


@router.get("/conversations/{cid}/files")
async def list_files(cid: str, svc=Depends(service)):
    return successResponse(data=await svc.list_files(cid))


@router.post("/conversations/{cid}/read")
async def read(cid: str, command: ReadPosition, svc=Depends(service)):
    result = await svc.mark_read(cid, command.seq)
    if result.get("seq", 0) > 0:
        await chat_runtime.broadcast(svc.actor, cid, "conversation.read", {"userId": svc.uid, "seq": result["seq"]})
    return successResponse(data=result)


@router.get("/presence")
async def bulk_presence(svc=Depends(service)):
    docs = await svc.db.chat_conversations.find(
        svc.scope(memberIds=svc.uid, kind="dm"), {"memberIds": 1}
    ).limit(200).to_list(200)
    peer_ids = sorted({m for d in docs for m in (d.get("memberIds") or []) if m != svc.uid})
    all_ids = sorted({*peer_ids, svc.uid})
    online_ids, statuses = await asyncio.gather(
        chat_runtime.online(svc.actor["company"], peer_ids),
        chat_runtime.statuses(svc.actor["company"], all_ids),
    )
    return successResponse(data={"onlineIds": online_ids, "statuses": statuses})


@router.get("/conversations/{cid}/presence")
async def presence(cid: str, svc=Depends(service)):
    conversation = await svc.conversation(cid)
    online_ids, statuses = await asyncio.gather(
        chat_runtime.online(svc.actor["company"], conversation["memberIds"]),
        chat_runtime.statuses(svc.actor["company"], conversation["memberIds"]),
    )
    return successResponse(data={"onlineIds": online_ids, "statuses": statuses})


@router.post("/conversations/{cid}/files/upload", status_code=201)
async def upload_direct(cid: str, file: UploadFile = File(...), svc=Depends(service)):
    await chat_runtime.limit(svc.actor, "upload", 30)
    return successResponse(201, data=await chat_storage.upload_direct(svc, cid, file))


@router.post("/conversations/{cid}/files")
async def upload(cid: str, command: FileUpload, svc=Depends(service)):
    await chat_runtime.limit(svc.actor, "upload", 15)
    return successResponse(data=await chat_storage.create_upload(svc, cid, command))


@router.post("/conversations/{cid}/files/{fid}/complete")
async def complete(cid: str, fid: str, svc=Depends(service)):
    await chat_runtime.limit(svc.actor, "complete", 30)
    return successResponse(data=await chat_storage.complete_upload(svc, cid, fid))


@router.get("/conversations/{cid}/files/{fid}/content")
async def file_content(cid: str, fid: str, request: Request, download: bool = Query(False), svc=Depends(service)):
    return await chat_storage.stream_content(svc, cid, fid, request, force_download=download)


@router.get("/conversations/{cid}/files/{fid}")
async def file_status(cid: str, fid: str, svc=Depends(service)):
    await svc.conversation(cid)
    file = await svc.db.chat_files.find_one(svc.scope(_id=oid(fid), conversationId=cid))
    if not file or (not file.get("messageId") and file["uploaderId"] != svc.uid):
        raise AppException(404, "File not found")
    return successResponse(data=public(file))


@router.get("/conversations/{cid}/files/{fid}/download")
async def download(cid: str, fid: str, svc=Depends(service)):
    return successResponse(data=await chat_storage.download(svc, cid, fid))


@router.get("/conversations/{cid}/calls")
async def calls(cid: str, svc=Depends(service)):
    await svc.conversation(cid)
    return successResponse(data=public(await svc.db.chat_calls.find(svc.scope(conversationId=cid)).sort("createdAt", -1).limit(20).to_list(20)))


@router.post("/conversations/{cid}/calls", status_code=201)
async def start_call(cid: str, command: CallCreate, svc=Depends(service)):
    await chat_runtime.limit(svc.actor, "call", 10)
    return successResponse(201, data=await chat_calls.start(svc, cid, command.kind))


@router.post("/conversations/{cid}/calls/{call_id}/join")
async def join_call(cid: str, call_id: str, svc=Depends(service)):
    await chat_runtime.limit(svc.actor, "join_call", 20)
    return successResponse(data=await chat_calls.join(svc, cid, call_id))


@router.post("/conversations/{cid}/calls/{call_id}/end")
async def end_call(cid: str, call_id: str, svc=Depends(service)):
    return successResponse(data=await chat_calls.end(svc, cid, call_id))


@router.post("/conversations/{cid}/calls/{call_id}/decline")
async def decline_call(cid: str, call_id: str, svc=Depends(service)):
    return successResponse(data=await chat_calls.decline(svc, cid, call_id))


@router.post("/media-webhook")
async def media_webhook(request: Request):
    body = await request.body()
    if len(body) > 256000:
        raise AppException(413, "Webhook too large")
    await chat_calls.webhook(body.decode(), request.headers.get("authorization", ""))
    return {"ok": True}


@router.post("/ws-ticket")
async def ws_ticket(request: Request, svc=Depends(service)):
    header = request.headers.get("authorization", "")
    token = header[7:] if header.startswith("Bearer ") else request.cookies.get("accessToken")
    return successResponse(data={"ticket": await chat_runtime.ticket(svc.actor, token), "expiresIn": 30})


@router.websocket("/ws")
async def websocket(ws: WebSocket, ticket: str = ""):
    settings = get_setting()
    allowed = {settings.CLIENT_URL.rstrip("/"), *[o.strip().rstrip("/") for o in settings.CHAT_ALLOWED_ORIGINS.split(",") if o.strip()]}
    if settings.ENV.lower() in ("development", "dev", "local"):
        allowed.update({"http://localhost:3000", "http://127.0.0.1:3000"})
    # Native mobile clients may omit Origin; browser clients must match our allowlist.
    origin = ws.headers.get("origin")
    if origin and origin.rstrip("/") not in allowed:
        await ws.close(code=4403)
        return
    socket = None
    sender = None
    try:
        chat_runtime.require_ready()
        credentials = await chat_runtime.consume_ticket(ticket)
        if not credentials:
            await ws.close(code=4401)
            return
        user = await authenticate(credentials["token"])
        await chat_runtime.limit(user, "ws_connect", 20)
        if sum(s.actor["id"] == user["id"] for s in chat_runtime.sockets) >= 5:
            await ws.close(code=4429)
            return
        await ws.accept()
        socket = Socket(ws, user)
        chat_runtime.sockets.add(socket)
        chat_runtime.enqueue(socket, {"event": "connected", "userId": user["id"]})

        async def send_queue():
            while True:
                await asyncio.wait_for(ws.send_json(await socket.queue.get()), timeout=10)
        sender = asyncio.create_task(send_queue())
        while True:
            # Short-lived tickets keep the access JWT out of proxy logs. Revalidate the
            # original JWT/user/company on every heartbeat, including expiry/suspension.
            user = await authenticate(credentials["token"])
            await chat_runtime.presence(user)
            raw = await asyncio.wait_for(ws.receive_text(), timeout=45)
            await chat_runtime.limit(user, "ws_commands", 120)
            if len(raw) > 2048:
                await ws.close(code=1009)
                break
            try:
                message = json.loads(raw)
                if not isinstance(message, dict):
                    raise ValueError()
            except (ValueError, TypeError):
                await ws.close(code=1007)
                break
            if message.get("type") == "ping":
                chat_runtime.enqueue(socket, {"event": "pong"})
            elif message.get("type") == "typing":
                try:
                    await chat_runtime.limit(user, "typing", 20, 10)
                    cid = str(message.get("conversationId", ""))
                    await ChatService(user).conversation(cid)
                    await chat_runtime.broadcast(user, cid, "typing", {"userId": user["id"], "name": user["name"]})
                except AppException:
                    pass
    except WebSocketDisconnect:
        pass
    except AppException as exc:
        with suppress(Exception):
            await ws.close(code={401: 4401, 403: 4403, 429: 4429}.get(exc.status_code, 1011))
    except asyncio.TimeoutError:
        with suppress(Exception):
            await ws.close(code=1001)
    finally:
        if socket:
            chat_runtime.sockets.discard(socket)
        if sender:
            sender.cancel()
            await asyncio.gather(sender, return_exceptions=True)
