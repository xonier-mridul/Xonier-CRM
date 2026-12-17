"""Tenant-scoped durable chat. Transactions atomically persist data and outbox events.

MongoDB must be a replica set (Atlas is supported). No process-local message state.
"""
import asyncio
import hashlib
import json
import re
from datetime import timedelta, timezone

from bson import ObjectId
from pymongo import ASCENDING, DESCENDING, IndexModel, ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.core.config import get_setting
from app.services.chat_auth import database
from app.services.chat_policy import now, oid, public, require_author, require_member, require_owner, validate_members
from app.utils.custom_exception import AppException


class ChatService:
    def __init__(self, actor):
        self.actor = actor
        self.uid, self.company = actor["id"], oid(actor["company"])
        self.db = database()

    def scope(self, **query):
        return {"companyId": self.company, **query}

    async def transaction(self, callback):
        async with await self.db.client.start_session() as session:
            return await session.with_transaction(callback)

    async def conversation(self, conversation_id, session=None):
        doc = await self.db.chat_conversations.find_one(self.scope(_id=oid(conversation_id)), session=session)
        require_member(doc, self.uid)
        return doc

    async def event(self, name, conversation_id, data, session=None, recipients=None):
        await self.db.chat_outbox.insert_one({
            "companyId": self.company, "event": name, "conversationId": str(conversation_id),
            "data": public(data), "recipients": recipients, "createdAt": now(),
            "availableAt": now(), "attempts": 0,
        }, session=session)

    async def users(self, search=""):
        query = self.scope(status="active", deletedAt=None)
        if search:
            query["$or"] = [{k: {"$regex": re.escape(search), "$options": "i"}} for k in ("firstName", "lastName")]
        docs = await self.db.users.find(query, {"firstName": 1, "lastName": 1}).sort("firstName", 1).limit(100).to_list(100)
        return [{"id": str(d["_id"]), "name": " ".join(filter(None, [d.get("firstName"), d.get("lastName")]))} for d in docs]

    async def _attach_member_avatars(self, docs):
        if not docs:
            return docs
        all_ids = {m for doc in docs for m in (doc.get("memberIds") or [])}
        valid_oids = []
        for mid in all_ids:
            try:
                valid_oids.append(oid(mid))
            except Exception:
                pass
        avatars = {}
        if valid_oids:
            users = await self.db.users.find(
                {"_id": {"$in": valid_oids}}, {"profilePicture": 1}
            ).to_list(len(valid_oids))
            avatars = {str(u["_id"]): u["profilePicture"] for u in users if u.get("profilePicture")}
        for doc in docs:
            doc["memberAvatars"] = {m: avatars[m] for m in (doc.get("memberIds") or []) if m in avatars}
        return docs

    async def list_conversations(self):
        docs = await self.db.chat_conversations.find(self.scope(memberIds=self.uid)).sort("updatedAt", -1).limit(200).to_list(200)
        # One aggregation, rather than a database round trip per conversation.
        counts = {}
        if docs:
            unread = await self.db.chat_messages.aggregate([
                {"$match": self.scope(senderId={"$ne": self.uid}, parentId=None, deletedAt=None,
                    **{"$or": [{"conversationId": str(doc["_id"]), "seq": {"$gt": doc.get("read", {}).get(self.uid, 0)}} for doc in docs]})},
                {"$group": {"_id": "$conversationId", "count": {"$sum": 1}}},
            ]).to_list(len(docs))
            counts = {item["_id"]: item["count"] for item in unread}
        for doc in docs:
            doc["unread"] = counts.get(str(doc["_id"]), 0)
        await self._attach_member_avatars(docs)
        return public(docs)

    async def discover(self):
        return public(await self.db.chat_conversations.find(self.scope(
            kind="channel", visibility="public", memberIds={"$ne": self.uid}),
            {"name": 1, "description": 1}).sort("name", 1).limit(100).to_list(100))

    async def create(self, command):
        members = validate_members(command.kind, command.memberIds, self.uid, get_setting().CHAT_MAX_MEMBERS)
        valid = await self.db.users.count_documents(self.scope(_id={"$in": [oid(u) for u in members]}, status="active", deletedAt=None))
        if valid != len(members):
            raise AppException(400, "Every member must be an active user in your company")
        dm_key = ":".join(members) if command.kind == "dm" else None
        if dm_key:
            existing = await self.db.chat_conversations.find_one(self.scope(dmKey=dm_key))
            if existing:
                return public(existing)
        people = await self.db.users.find(self.scope(_id={"$in": [oid(u) for u in members]}), {"firstName": 1, "lastName": 1}).to_list(len(members))
        names = {str(p["_id"]): " ".join(filter(None, [p.get("firstName"), p.get("lastName")])) for p in people}
        doc = {"_id": ObjectId(), "companyId": self.company, "kind": command.kind,
               "name": command.name, "description": command.description, "visibility": command.visibility,
               "ownerId": self.uid, "memberIds": members, "memberNames": names, "read": {},
               "lastSeq": 0, "createdAt": now(), "updatedAt": now(), "lastMessage": None}
        if dm_key:
            doc["dmKey"] = dm_key

        async def commit(session):
            await self.db.chat_conversations.insert_one(doc, session=session)
            await self.event("conversation.updated", doc["_id"], doc, session)
        try:
            await self.transaction(commit)
        except DuplicateKeyError:
            if not dm_key:
                raise
            return public(await self.db.chat_conversations.find_one(self.scope(dmKey=dm_key)))
        return public(doc)

    async def update_conversation(self, conversation_id, command):
        async def commit(session):
            doc = await self.db.chat_conversations.find_one(self.scope(_id=oid(conversation_id)), session=session)
            if not doc:
                raise AppException(404, "Conversation not found")
            if doc["kind"] == "dm":
                raise AppException(400, "Direct messages cannot be renamed or archived")
            require_owner(doc, self.uid)
            if command.name is not None:
                doc["name"] = command.name
            if command.description is not None:
                doc["description"] = command.description
            if command.archived is not None:
                doc["archived"] = command.archived
            doc["updatedAt"] = now()
            await self.db.chat_conversations.replace_one(self.scope(_id=doc["_id"]), doc, session=session)
            await self.event("conversation.updated", doc["_id"], doc, session)
            return public(doc)
        return await self.transaction(commit)

    async def membership(self, conversation_id, add=None, remove=None, join=False):
        async def commit(session):
            doc = await self.db.chat_conversations.find_one(self.scope(_id=oid(conversation_id)), session=session)
            if not doc:
                raise AppException(404, "Conversation not found")
            if join:
                if doc["kind"] != "channel" or doc["visibility"] != "public":
                    raise AppException(404, "Channel not found")
                adding = [self.uid]
            else:
                require_owner(doc, self.uid)
                adding = add or []
            if remove == doc["ownerId"]:
                raise AppException(400, "The conversation owner cannot be removed")
            old_members = doc["memberIds"][:]
            members = validate_members(doc["kind"], [*doc["memberIds"], *adding], doc["ownerId"], get_setting().CHAT_MAX_MEMBERS)
            if adding:
                people = await self.db.users.find(self.scope(_id={"$in": [oid(u) for u in adding]}, status="active", deletedAt=None), session=session).to_list(len(adding))
                if len(people) != len(set(adding)):
                    raise AppException(400, "Members must be active users in your company")
                for p in people:
                    doc["memberNames"][str(p["_id"])] = " ".join(filter(None, [p.get("firstName"), p.get("lastName")]))
            if remove:
                members = [u for u in members if u != remove]
                doc["memberNames"].pop(remove, None)
                # Calls are closed before removal, ensuring issued media grants cannot linger.
                if doc.get("activeCallId"):
                    raise AppException(409, "End the active call before removing a member")
            doc.update(memberIds=members, updatedAt=now())
            await self.db.chat_conversations.replace_one(self.scope(_id=doc["_id"]), doc, session=session)
            await self.event("conversation.updated", doc["_id"], doc, session)
            if remove in old_members:
                await self.event("conversation.removed", doc["_id"], {"id": str(doc["_id"])}, session, [remove])
            return public(doc)
        return await self.transaction(commit)

    async def messages(self, conversation_id, before=None, after=None, parent_id=None, search=""):
        await self.conversation(conversation_id)
        query = self.scope(conversationId=conversation_id, parentId=parent_id, deletedAt=None)
        if before is not None:
            query["seq"] = {"$lt": before}
        if after is not None:
            query["seq"] = {"$gt": after}
        if search:
            query.update(text={"$regex": re.escape(search), "$options": "i"})
        direction = 1 if after is not None else -1
        docs = await self.db.chat_messages.find(query).sort("seq", direction).limit(51).to_list(51)
        more = len(docs) > 50
        docs = docs[:50]
        if direction == -1:
            docs.reverse()
        return {"items": public(docs), "hasMore": more}

    async def send(self, conversation_id, command):
        client_id = str(command.clientId)
        request_hash = hashlib.sha256(json.dumps({"text": command.text, "parentId": command.parentId,
            "attachments": sorted(set(command.attachmentIds))}, sort_keys=True).encode()).hexdigest()

        def replay(existing):
            if existing.get("requestHash") != request_hash:
                raise AppException(409, "This message id was already used for different content")
            return public(existing)

        async def commit(session):
            doc = await self.conversation(conversation_id, session)
            if doc.get("archived"):
                raise AppException(409, "This conversation is archived")
            existing = await self.db.chat_messages.find_one(self.scope(
                conversationId=conversation_id, senderId=self.uid, clientId=client_id), session=session)
            if existing:
                return replay(existing)
            if command.parentId:
                parent = await self.db.chat_messages.find_one(self.scope(
                    _id=oid(command.parentId), conversationId=conversation_id, parentId=None, deletedAt=None), session=session)
                if not parent:
                    raise AppException(404, "Thread not found")
            attachments = []
            for file_id in dict.fromkeys(command.attachmentIds):
                file = await self.db.chat_files.find_one(self.scope(_id=oid(file_id), conversationId=conversation_id,
                    uploaderId=self.uid, state={"$in": ["scanning", "ready"]}, messageId=None), session=session)
                if not file:
                    raise AppException(400, "Attachment is unavailable or already attached")
                attachments.append({"id": file_id, "name": file["name"], "size": file["size"], "contentType": file["contentType"], "state": file["state"]})
            # The counter and message commit together: cursors cannot skip a late commit.
            updated = await self.db.chat_conversations.find_one_and_update(self.scope(_id=doc["_id"]),
                {"$inc": {"lastSeq": 1}, "$set": {"updatedAt": now()}}, session=session, return_document=ReturnDocument.AFTER)
            message = {"_id": ObjectId(), "companyId": self.company, "conversationId": conversation_id,
                "senderId": self.uid, "senderName": self.actor["name"], "clientId": client_id, "requestHash": request_hash,
                "text": command.text, "parentId": command.parentId, "attachments": attachments,
                "seq": updated["lastSeq"], "version": 1, "reactions": {}, "replyCount": 0,
                "createdAt": now(), "editedAt": None, "deletedAt": None}
            await self.db.chat_messages.insert_one(message, session=session)
            if attachments:
                await self.db.chat_files.update_many(self.scope(_id={"$in": [oid(a["id"]) for a in attachments]}),
                    {"$set": {"messageId": str(message["_id"]) }}, session=session)
            if command.parentId:
                await self.db.chat_messages.update_one(self.scope(_id=oid(command.parentId)), {"$inc": {"replyCount": 1, "version": 1}}, session=session)
            else:
                if command.text:
                    preview_text = command.text[:140]
                elif len(attachments) == 1:
                    preview_text = f"📎 {attachments[0]['name']}"[:140]
                else:
                    preview_text = f"📎 Shared {len(attachments)} files"
                await self.db.chat_conversations.update_one(self.scope(_id=doc["_id"]), {"$set": {"lastMessage": {
                    "text": preview_text, "senderName": self.actor["name"], "seq": message["seq"]}}}, session=session)
            await self.event("message.created", conversation_id, message, session)
            return public(message)
        try:
            return await self.transaction(commit)
        except DuplicateKeyError:
            await self.conversation(conversation_id)
            return replay(await self.db.chat_messages.find_one(self.scope(conversationId=conversation_id, senderId=self.uid, clientId=client_id)))

    async def change_message(self, conversation_id, message_id, text=None, version=None, emoji=None, delete=False, toggle_pin=False):
        async def commit(session):
            conversation = await self.conversation(conversation_id, session)
            message = await self.db.chat_messages.find_one(self.scope(_id=oid(message_id), conversationId=conversation_id), session=session)
            if not message:
                raise AppException(404, "Message not found")
            if emoji:
                if message.get("deletedAt"):
                    raise AppException(409, "Message has been deleted")
                already_same = self.uid in message["reactions"].get(emoji, [])
                # Enforce one reaction per user per message: clear any prior reaction by this user
                for existing_emoji in list(message["reactions"].keys()):
                    remaining = [u for u in message["reactions"][existing_emoji] if u != self.uid]
                    if remaining:
                        message["reactions"][existing_emoji] = sorted(remaining)
                    else:
                        message["reactions"].pop(existing_emoji, None)
                if not already_same:
                    users = set(message["reactions"].get(emoji, []))
                    users.add(self.uid)
                    message["reactions"][emoji] = sorted(users)
            elif toggle_pin:
                if message.get("deletedAt"):
                    raise AppException(409, "Message has been deleted")
                if message.get("pinnedAt"):
                    message["pinnedAt"] = None
                    message["pinnedBy"] = None
                else:
                    message["pinnedAt"] = now()
                    message["pinnedBy"] = self.actor["name"]
            else:
                require_author(message, self.uid)
                if version is not None and message["version"] != version:
                    raise AppException(409, "Message changed; refresh before editing")
                message["text"] = "" if delete else text
                message["editedAt"] = now()
                if delete:
                    message.update(deletedAt=now(), attachments=[], reactions={})
            message["version"] += 1
            await self.db.chat_messages.replace_one(self.scope(_id=message["_id"]), message, session=session)
            if delete and message.get("parentId"):
                await self.db.chat_messages.update_one(
                    self.scope(_id=oid(message["parentId"]), replyCount={"$gt": 0}),
                    {"$inc": {"replyCount": -1, "version": 1}},
                    session=session,
                )
            if (conversation.get("lastMessage") or {}).get("seq") == message["seq"]:
                if delete:
                    prev = await self.db.chat_messages.find_one(
                        self.scope(conversationId=conversation_id, parentId=None, deletedAt=None, _id={"$ne": message["_id"]}),
                        sort=[("seq", -1)],
                        session=session,
                    )
                    if prev:
                        prev_atts = prev.get("attachments") or []
                        if prev.get("text"):
                            prev_text = prev["text"][:140]
                        elif len(prev_atts) == 1:
                            prev_text = f"📎 {prev_atts[0]['name']}"[:140]
                        elif len(prev_atts) > 1:
                            prev_text = f"📎 Shared {len(prev_atts)} files"
                        else:
                            prev_text = ""
                        new_last = {"text": prev_text, "senderName": prev["senderName"], "seq": prev["seq"]}
                    else:
                        new_last = None
                    await self.db.chat_conversations.update_one(
                        self.scope(_id=conversation["_id"]),
                        {"$set": {"lastMessage": new_last}},
                        session=session,
                    )
                else:
                    await self.db.chat_conversations.update_one(self.scope(_id=conversation["_id"]), {"$set": {
                        "lastMessage.text": message["text"][:140] or "Shared a file"}}, session=session)
            await self.event("message.updated", conversation_id, message, session)
            return public(message)
        return await self.transaction(commit)

    async def mark_read(self, conversation_id, seq):
        doc = await self.conversation(conversation_id)
        seq = min(seq, doc["lastSeq"])
        await self.db.chat_conversations.update_one(self.scope(_id=doc["_id"], memberIds=self.uid), {"$max": {f"read.{self.uid}": seq}})
        return {"seq": seq}

    async def list_pinned(self, conversation_id):
        await self.conversation(conversation_id)
        docs = await self.db.chat_messages.find(
            self.scope(conversationId=conversation_id, deletedAt=None, pinnedAt={"$ne": None})
        ).sort("pinnedAt", -1).limit(50).to_list(50)
        return public(docs)

    async def list_files(self, conversation_id):
        conv = await self.conversation(conversation_id)
        docs = await self.db.chat_files.find(
            self.scope(conversationId=conversation_id, state="ready", messageId={"$ne": None})
        ).sort("createdAt", -1).limit(100).to_list(100)
        if not docs:
            return []
        msg_ids = [oid(d["messageId"]) for d in docs if d.get("messageId")]
        active_msgs = await self.db.chat_messages.find(
            self.scope(_id={"$in": msg_ids}, deletedAt=None), {"_id": 1}
        ).to_list(len(msg_ids))
        active_set = {str(m["_id"]) for m in active_msgs}
        names = conv.get("memberNames") or {}
        items = []
        for d in docs:
            if d.get("messageId") in active_set:
                item = public(d)
                item["uploaderName"] = names.get(d.get("uploaderId"), "Teammate")
                items.append(item)
        return items

    async def create_reminder(self, command):
        conv = await self.conversation(command.conversationId)
        msg = await self.db.chat_messages.find_one(
            self.scope(_id=oid(command.messageId), conversationId=command.conversationId, deletedAt=None)
        )
        if not msg:
            raise AppException(404, "Message not found")
        remind_at = command.remindAt
        if remind_at.tzinfo is None:
            remind_at = remind_at.replace(tzinfo=timezone.utc)
        else:
            remind_at = remind_at.astimezone(timezone.utc)
        if remind_at <= now() - timedelta(seconds=10):
            raise AppException(400, "Reminder time must be in the future")

        names = conv.get("memberNames") or {}
        if conv.get("kind") == "dm":
            other = next((m for m in (conv.get("memberIds") or []) if m != self.uid), None)
            conv_name = names.get(other, "Direct message") if other else f"{names.get(self.uid, 'Personal Space')} (you)"
        else:
            conv_name = conv.get("name") or "Conversation"

        atts = msg.get("attachments") or []
        if msg.get("text"):
            preview = msg["text"].strip()[:240]
        elif len(atts) == 1:
            preview = f"📎 {atts[0].get('name', 'Attachment')}"[:240]
        elif len(atts) > 1:
            preview = f"📎 {len(atts)} attachments"
        else:
            preview = "Message"

        doc = {
            "companyId": self.company,
            "userId": self.uid,
            "conversationId": command.conversationId,
            "conversationName": conv_name,
            "messageId": str(msg["_id"]),
            "senderName": msg.get("senderName") or "Teammate",
            "messagePreview": preview,
            "note": (command.note or "").strip(),
            "remindAt": remind_at,
            "status": "pending",
            "createdAt": now(),
            "triggeredAt": None,
            "completedAt": None,
        }
        res = await self.db.chat_reminders.insert_one(doc)
        doc["_id"] = res.inserted_id
        return public(doc)

    async def list_reminders(self, include_completed: bool = False):
        current_time = now()
        await self.db.chat_reminders.update_many(
            self.scope(userId=self.uid, status="pending", remindAt={"$lte": current_time}),
            {"$set": {"status": "triggered", "triggeredAt": current_time}},
        )
        statuses = ["triggered", "pending", "completed"] if include_completed else ["triggered", "pending"]
        docs = await self.db.chat_reminders.find(
            self.scope(userId=self.uid, status={"$in": statuses})
        ).sort("remindAt", 1).limit(100).to_list(100)
        return public(docs)

    async def update_reminder(self, reminder_id: str, command):
        doc = await self.db.chat_reminders.find_one(self.scope(_id=oid(reminder_id), userId=self.uid))
        if not doc:
            raise AppException(404, "Reminder not found")
        updates = {}
        if command.remindAt is not None:
            remind_at = command.remindAt
            remind_at = remind_at.replace(tzinfo=timezone.utc) if remind_at.tzinfo is None else remind_at.astimezone(timezone.utc)
            if remind_at <= now() - timedelta(seconds=10):
                raise AppException(400, "Snooze time must be in the future")
            updates["remindAt"] = remind_at
            updates["status"] = "pending"
            updates["triggeredAt"] = None
        if command.status is not None:
            updates["status"] = command.status
            if command.status == "completed":
                updates["completedAt"] = now()
        if command.note is not None:
            updates["note"] = command.note.strip()
        if updates:
            await self.db.chat_reminders.update_one(
                self.scope(_id=doc["_id"], userId=self.uid),
                {"$set": updates},
            )
            doc.update(updates)
        return public(doc)

    async def delete_reminder(self, reminder_id: str):
        res = await self.db.chat_reminders.delete_one(self.scope(_id=oid(reminder_id), userId=self.uid))
        if res.deleted_count == 0:
            raise AppException(404, "Reminder not found")
        return {"deleted": True, "id": reminder_id}

    async def global_search(self, q: str, scope: str = "all"):
        term = (q or "").strip()
        if not term:
            return {"conversations": [], "messages": [], "files": []}
        pattern = re.escape(term)
        regex = {"$regex": pattern, "$options": "i"}

        convs = await self.db.chat_conversations.find(
            self.scope(memberIds=self.uid)
        ).sort("updatedAt", DESCENDING).limit(200).to_list(200)
        if not convs:
            return {"conversations": [], "messages": [], "files": []}

        conv_map = {}
        conv_name_map = {}
        conv_kind_map = {}
        for c in convs:
            cid = str(c["_id"])
            conv_map[cid] = c
            names = c.get("memberNames") or {}
            if c.get("kind") == "dm":
                other = next((m for m in (c.get("memberIds") or []) if m != self.uid), None)
                cname = names.get(other, "Direct message") if other else f"{names.get(self.uid, 'Personal Space')} (you)"
            else:
                cname = c.get("name") or "Conversation"
            conv_name_map[cid] = cname
            conv_kind_map[cid] = c.get("kind", "dm")

        cids = list(conv_map.keys())
        lower_term = term.lower()

        matched_convs = []
        if scope in ("all", "conversations"):
            for cid, c in conv_map.items():
                cname = conv_name_map[cid]
                desc = c.get("description") or ""
                if lower_term in cname.lower() or lower_term in desc.lower():
                    matched_convs.append({
                        "id": cid,
                        "kind": c.get("kind", "dm"),
                        "name": cname,
                        "description": desc,
                        "visibility": c.get("visibility", "private"),
                    })
                    if len(matched_convs) >= 15:
                        break

        matched_messages = []
        if scope in ("all", "messages"):
            msg_docs = await self.db.chat_messages.find(
                self.scope(conversationId={"$in": cids}, deletedAt=None, text=regex)
            ).sort("createdAt", DESCENDING).limit(30).to_list(30)
            for m in msg_docs:
                item = public(m)
                cid = item["conversationId"]
                item["conversationName"] = conv_name_map.get(cid, "Conversation")
                item["conversationKind"] = conv_kind_map.get(cid, "dm")
                matched_messages.append(item)

        matched_files = []
        if scope in ("all", "files"):
            file_docs = await self.db.chat_files.find(
                self.scope(conversationId={"$in": cids}, state="ready", messageId={"$ne": None}, name=regex)
            ).sort("createdAt", DESCENDING).limit(30).to_list(30)
            if file_docs:
                msg_ids = [oid(f["messageId"]) for f in file_docs if f.get("messageId")]
                active_msgs = await self.db.chat_messages.find(
                    self.scope(_id={"$in": msg_ids}, deletedAt=None), {"_id": 1}
                ).to_list(len(msg_ids))
                active_set = {str(m["_id"]) for m in active_msgs}
                for f in file_docs:
                    if f.get("messageId") in active_set:
                        item = public(f)
                        cid = item.get("conversationId", "")
                        c = conv_map.get(cid) or {}
                        names = c.get("memberNames") or {}
                        item["conversationName"] = conv_name_map.get(cid, "Conversation")
                        item["uploaderName"] = names.get(f.get("uploaderId"), "Teammate")
                        matched_files.append(item)

        return {
            "conversations": matched_convs,
            "messages": matched_messages,
            "files": matched_files,
        }


async def init_chat_indexes():
    db = database()
    hello = await db.command("hello")
    if not hello.get("setName") and hello.get("msg") != "isdbgrid":
        raise RuntimeError("Team chat requires MongoDB replica set/Atlas for atomic message delivery")
    await db.chat_conversations.create_indexes([
        IndexModel([("companyId", ASCENDING), ("memberIds", ASCENDING), ("updatedAt", DESCENDING)]),
        IndexModel([("companyId", ASCENDING), ("dmKey", ASCENDING)], unique=True,
                   partialFilterExpression={"dmKey": {"$type": "string"}}),
    ])
    await db.chat_messages.create_indexes([
        IndexModel([("companyId", 1), ("conversationId", 1), ("seq", 1)], unique=True),
        IndexModel([("companyId", 1), ("conversationId", 1), ("senderId", 1), ("clientId", 1)], unique=True),
        IndexModel([("companyId", 1), ("conversationId", 1), ("parentId", 1), ("seq", -1)]),
    ])
    await db.chat_outbox.create_indexes([
        IndexModel([("availableAt", 1)]),
        IndexModel([("deliveredAt", 1)], expireAfterSeconds=86400),
    ])
    await db.chat_files.create_index([("state", 1), ("scanLease", 1)])
    await db.chat_calls.create_index([("companyId", 1), ("conversationId", 1), ("createdAt", -1)])
    await db.chat_reminders.create_index([("companyId", 1), ("userId", 1), ("status", 1), ("remindAt", 1)])
