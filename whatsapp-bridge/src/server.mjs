import http from "node:http";
import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";
import pino from "pino";
import QRCode from "qrcode";
import makeWASocket, {
  BufferJSON,
  DEFAULT_CONNECTION_CONFIG,
  DisconnectReason,
  fetchLatestWaWebVersion,
  initAuthCreds,
  proto,
  Browsers,
  jidNormalizedUser,
  normalizeMessageContent,
} from "@whiskeysockets/baileys";
import { verifyTicket, seal, unseal, scope } from "./security.mjs";
import {
  ContactDirectory,
  mergeChatAliases,
  phoneFromJid,
  pnJidFromValue,
} from "./contacts.mjs";
import { isSessionOwnerActive } from "./session_access.mjs";

// libsignal logs session objects directly to console, outside the Baileys logger.
const signalSessionLogs = new Set([
  "Closing session:",
  "Opening session:",
  "Removing old closed session:",
  "Session already closed",
]);
for (const level of ["info", "warn"]) {
  const write = console[level].bind(console);
  console[level] = (message, ...args) => {
    if (signalSessionLogs.has(message)) return;
    write(message, ...args);
  };
}

const secret = process.env.WHATSAPP_BRIDGE_SECRET || "";
const encryptionKey = Buffer.from(
  process.env.WHATSAPP_SESSION_KEY || "",
  "base64",
);
if (
  secret.length < 32 ||
  encryptionKey.length !== 32 ||
  !process.env.MONGO_URI ||
  !process.env.DATABASE_NAME
) {
  throw new Error(
    "Configure MongoDB, a bridge secret of at least 32 characters and a 32-byte base64 session key",
  );
}
const client = new MongoClient(process.env.MONGO_URI);
await client.connect();
const db = client.db(process.env.DATABASE_NAME);
const connections = db.collection("whatsapp_connections");
const auth = db.collection("whatsapp_auth");
const chats = db.collection("whatsapp_chats");
const messages = db.collection("whatsapp_messages");
const sends = db.collection("whatsapp_sends");
const contacts = db.collection("whatsapp_contacts");
const directory = new ContactDirectory(contacts);
const profilePhotoLocks = new Map();
const groupMetadataLocks = new Map();
const allGroupsSyncLocks = new Map();
const historyBackfillLocks = new Map();
await Promise.all([
  contacts.createIndex({ sid: 1, jid: 1 }, { unique: true }),
  connections.createIndex({ company: 1, owner: 1 }, { unique: true }),
  connections.createIndex(
    { phone: 1 },
    { unique: true, partialFilterExpression: { phone: { $type: "string" } } },
  ),
  chats.createIndex({ sid: 1, jid: 1 }, { unique: true }),
  chats.createIndex({ sid: 1, timestamp: -1 }),
  messages.createIndex({ sid: 1, jid: 1, messageId: 1 }, { unique: true }),
  messages.createIndex({ sid: 1, jid: 1, timestamp: -1 }),
]);
// Exactly one socket owner across worker replicas/restarts. Expired leases recover after a crash.
const leaseOwner = randomUUID();
const leases = db.collection("whatsapp_worker_leases");
let leaseAcquired = false;
for (let attempt = 0; attempt < 8; attempt += 1) {
  try {
    await leases.updateOne(
      { _id: "worker", expiresAt: { $lt: new Date() } },
      { $set: { owner: leaseOwner, expiresAt: new Date(Date.now() + 45000) } },
      { upsert: true },
    );
    leaseAcquired = true;
    break;
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}
if (!leaseAcquired) {
  throw new Error(
    "Another WhatsApp worker is active; run exactly one bridge replica",
  );
}
const leaseTimer = setInterval(async () => {
  try {
    const result = await leases.updateOne(
      { _id: "worker", owner: leaseOwner },
      { $set: { expiresAt: new Date(Date.now() + 45000) } },
    );
    if (!result.matchedCount) process.exit(1);
  } catch {
    process.exit(1);
  }
}, 10000);
const live = new Map();
const locks = new Map();
const logger = pino({ level: "silent" }); // Never log QR, credentials, message bodies or WhatsApp internal errors.
let webVersion = DEFAULT_CONNECTION_CONFIG.version;
let refreshWebVersionAt = 0;
let webVersionLookup;
async function getWebVersion() {
  if (Date.now() < refreshWebVersionAt) return webVersion;
  webVersionLookup ??= fetchLatestWaWebVersion({
    signal: AbortSignal.timeout(4000),
  })
    .then((result) => {
      if (result.isLatest) webVersion = result.version;
      refreshWebVersionAt = Date.now() + (result.isLatest ? 3600000 : 30000);
      return webVersion;
    })
    .finally(() => {
      webVersionLookup = undefined;
    });
  return webVersionLookup;
}
const fail = (status, message) => Object.assign(new Error(message), { status });
const safeJid = (jid) =>
  typeof jid === "string" &&
  /^[0-9A-Za-z_.:-]+@(s\.whatsapp\.net|lid|g\.us)$/.test(jid) &&
  jid.length <= 160;
const directJid = (jid) => safeJid(jid) && !jid.endsWith("@g.us");
async function serialized(sid, fn) {
  const previous = locks.get(sid) || Promise.resolve();
  const task = previous.catch(() => {}).then(fn);
  locks.set(sid, task);
  try {
    return await task;
  } finally {
    if (locks.get(sid) === task) locks.delete(sid);
  }
}
async function authState(sid) {
  const read = async (name) => {
    const row = await auth.findOne({ _id: `${sid}:${name}` });
    return row
      ? JSON.parse(
          unseal(row.value, encryptionKey, `${sid}:${name}`),
          BufferJSON.reviver,
        )
      : null;
  };
  const write = async (name, value) => {
    const id = `${sid}:${name}`;
    if (value == null) return auth.deleteOne({ _id: id });
    await auth.updateOne(
      { _id: id },
      {
        $set: {
          sid,
          value: seal(
            JSON.stringify(value, BufferJSON.replacer),
            encryptionKey,
            id,
          ),
        },
      },
      { upsert: true },
    );
  };
  const creds = (await read("creds")) || initAuthCreds();
  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const values = {};
          for (const id of ids) {
            let value = await read(`${type}:${id}`);
            if (type === "app-state-sync-key" && value)
              value = proto.Message.AppStateSyncKeyData.fromObject(value);
            if (value) values[id] = value;
          }
          return values;
        },
        set: async (data) => {
          for (const [type, entries] of Object.entries(data))
            for (const [id, value] of Object.entries(entries))
              await write(`${type}:${id}`, value);
        },
      },
    },
    save: () => write("creds", creds),
  };
}
function quotedContent(target) {
  const caption = target.text || undefined;
  const mimetype = target.mimeType || undefined;
  switch (target.type) {
    case "image":
      return { imageMessage: { caption, mimetype } };
    case "video":
      return { videoMessage: { caption, mimetype } };
    case "audio":
      return { audioMessage: { mimetype } };
    case "document":
      return {
        documentMessage: {
          caption,
          mimetype,
          fileName: target.fileName || undefined,
        },
      };
    default:
      return { conversation: target.text || "" };
  }
}

function replyPreview(context) {
  if (
    typeof context?.stanzaId !== "string" ||
    !context.stanzaId ||
    context.stanzaId.length > 160
  )
    return null;
  const content = context.quotedMessage || {};
  const image = content.imageMessage;
  const video = content.videoMessage;
  const document =
    content.documentMessage ||
    content.documentWithCaptionMessage?.message?.documentMessage;
  const text =
    content.conversation ||
    content.extendedTextMessage?.text ||
    image?.caption ||
    video?.caption ||
    document?.caption ||
    document?.fileName;
  return {
    messageId: context.stanzaId,
    text: typeof text === "string" ? text.slice(0, 300) : "",
    type: image
      ? "image"
      : video
        ? "video"
        : document
          ? "document"
          : content.audioMessage
            ? "audio"
            : "text",
    ...(safeJid(context.participant)
      ? { participant: context.participant }
      : {}),
  };
}

async function saveMessages(sid, batch, extrasByMsgId = new Map()) {
  const rows = [];
  const previews = new Map();
  const mappings = new Map();
  const senderContacts = [];
  for (const message of batch) {
    const jid = message.key?.remoteJid;
    if (!safeJid(jid) || !message.key?.id || !message.message) continue;
    if (
      jid.endsWith("@lid") &&
      message.key.remoteJidAlt?.endsWith("@s.whatsapp.net")
    )
      mappings.set(jid, message.key.remoteJidAlt);
    const rawSender = message.key?.participant || message.participant || null;
    const rawSenderAlt = message.key?.participantAlt || null;
    if (
      rawSender?.endsWith("@lid") &&
      rawSenderAlt?.endsWith("@s.whatsapp.net")
    )
      mappings.set(rawSender, rawSenderAlt);
    else if (
      rawSenderAlt?.endsWith("@lid") &&
      rawSender?.endsWith("@s.whatsapp.net")
    )
      mappings.set(rawSenderAlt, rawSender);
    const senderJid = rawSender ? jidNormalizedUser(rawSender) : null;
    const senderPnJid = rawSender?.endsWith("@s.whatsapp.net")
      ? jidNormalizedUser(rawSender)
      : rawSenderAlt?.endsWith("@s.whatsapp.net")
        ? jidNormalizedUser(rawSenderAlt)
        : null;
    const senderPhone =
      phoneFromJid(senderPnJid) || phoneFromJid(senderJid) || null;
    const rawPush = [message.pushName, message.verifiedBizName].find(
      (v) => typeof v === "string" && v.trim(),
    );
    const pushName = rawPush ? rawPush.trim().slice(0, 120) : null;
    if (senderJid && !message.key.fromMe && (senderPnJid || pushName)) {
      senderContacts.push({
        id: senderJid,
        ...(senderPnJid ? { phoneNumber: senderPnJid } : {}),
        ...(pushName ? { notify: pushName } : {}),
      });
    }
    const content = normalizeMessageContent(message.message) || {};
    if (
      content.protocolMessage?.type ===
        proto.Message.ProtocolMessage.Type.MESSAGE_EDIT &&
      content.protocolMessage?.key?.id
    ) {
      const editedInner =
        normalizeMessageContent(content.protocolMessage.editedMessage) || {};
      const editedText =
        editedInner.conversation ||
        editedInner.extendedTextMessage?.text ||
        editedInner.imageMessage?.caption ||
        editedInner.videoMessage?.caption ||
        editedInner.documentMessage?.caption ||
        "";
      if (editedText) {
        const editTs = Number(
          message.messageTimestamp || Math.floor(Date.now() / 1000),
        );
        await messages.updateMany(
          { sid, jid, messageId: content.protocolMessage.key.id },
          {
            $set: {
              text: editedText.slice(0, 65536),
              edited: true,
              editedAt: editTs,
            },
          },
        );
      }
      continue;
    }
    // Respect disappearing/view-once content: don't copy it into the CRM.
    if (
      message.message.viewOnceMessage ||
      message.message.viewOnceMessageV2 ||
      message.message.viewOnceMessageV2Extension ||
      message.message.ephemeralMessage ||
      Object.values(content).some(
        (value) => value?.contextInfo?.expiration || value?.viewOnce,
      )
    )
      continue;
    const docMsg =
      content.documentMessage ||
      content.documentWithCaptionMessage?.message?.documentMessage;
    const imgMsg = content.imageMessage;
    const vidMsg = content.videoMessage;
    const audMsg = content.audioMessage;
    const text =
      content.conversation ||
      content.extendedTextMessage?.text ||
      imgMsg?.caption ||
      vidMsg?.caption ||
      docMsg?.caption ||
      "";
    const type =
      content.conversation || content.extendedTextMessage
        ? "text"
        : imgMsg
          ? "image"
          : vidMsg
            ? "video"
            : audMsg
              ? "audio"
              : docMsg
                ? "document"
                : "unsupported";
    if (type === "unsupported" && !text) continue;
    const timestamp = Number(
      message.messageTimestamp || Math.floor(Date.now() / 1000),
    );
    const extra = extrasByMsgId.get(message.key.id) || {};
    const mediaObj = imgMsg || vidMsg || audMsg || docMsg || {};
    const fileName = docMsg?.fileName || extra.fileName || null;
    const mimeType = mediaObj.mimetype || extra.mimeType || null;
    const rawLen = Number(
      mediaObj.fileLength?.low ?? mediaObj.fileLength ?? extra.fileSize ?? 0,
    );
    const fileSize = Number.isFinite(rawLen) && rawLen > 0 ? rawLen : null;
    const mediaUrl = extra.mediaUrl || null;
    const replyTo = replyPreview(
      (content.extendedTextMessage || imgMsg || vidMsg || audMsg || docMsg)
        ?.contextInfo,
    );
    rows.push({
      sid,
      jid,
      messageId: message.key.id,
      text: text.slice(0, 65536),
      type,
      timestamp,
      fromMe: Boolean(message.key.fromMe),
      status: message.status ?? 1,
      ...(senderJid ? { senderJid } : {}),
      ...(senderPhone ? { senderPhone } : {}),
      ...(pushName ? { senderName: pushName } : {}),
      ...(fileName ? { fileName: String(fileName).slice(0, 255) } : {}),
      ...(mimeType ? { mimeType: String(mimeType).slice(0, 120) } : {}),
      ...(fileSize ? { fileSize } : {}),
      ...(mediaUrl ? { mediaUrl } : {}),
      ...(replyTo ? { replyTo } : {}),
    });
    const rawBodyPreview =
      text.slice(0, 160) ||
      (fileName ? `[${type}: ${fileName}]`.slice(0, 160) : `[${type}]`);
    const groupSenderPrefix =
      jid.endsWith("@g.us") && !message.key.fromMe
        ? pushName || senderPhone || ""
        : "";
    const previewLabel = groupSenderPrefix
      ? `${groupSenderPrefix}: ${rawBodyPreview}`.slice(0, 160)
      : rawBodyPreview;
    if (!previews.has(jid) || previews.get(jid).timestamp <= timestamp)
      previews.set(jid, { sid, jid, timestamp, preview: previewLabel });
  }
  for (let offset = 0; offset < rows.length; offset += 200) {
    await messages.bulkWrite(
      rows
        .slice(offset, offset + 200)
        .map(
          ({ status, senderJid, senderPhone, senderName, replyTo, ...row }) => {
            const senderExtra = {
              ...(senderJid ? { senderJid } : {}),
              ...(senderPhone ? { senderPhone } : {}),
              ...(senderName ? { senderName } : {}),
              ...(replyTo ? { replyTo } : {}),
            };
            return {
              updateOne: {
                filter: { sid, jid: row.jid, messageId: row.messageId },
                update: {
                  $setOnInsert: status > 1 ? row : { ...row, status },
                  ...(status > 1 ? { $max: { status } } : {}),
                  ...(Object.keys(senderExtra).length
                    ? { $set: senderExtra }
                    : {}),
                },
                upsert: true,
              },
            };
          },
        ),
      { ordered: true },
    );
  }
  const items = [...previews.values()];
  for (let offset = 0; offset < items.length; offset += 200) {
    const chunk = items.slice(offset, offset + 200);
    await chats.bulkWrite(
      chunk.map((row) => ({
        updateOne: {
          filter: { sid, jid: row.jid },
          update: {
            $setOnInsert: {
              sid,
              jid: row.jid,
              name: row.jid.split("@")[0],
              timestamp: 0,
            },
          },
          upsert: true,
        },
      })),
      { ordered: true },
    );
    // Older history batches must not replace the newest preview.
    await chats.bulkWrite(
      chunk.map((row) => ({
        updateOne: {
          filter: { sid, jid: row.jid, timestamp: { $lte: row.timestamp } },
          update: { $set: row },
        },
      })),
      { ordered: true },
    );
  }
  await directory.map(
    sid,
    [...mappings].map(([lid, pn]) => ({ lid, pn })),
  );
  if (senderContacts.length) await directory.absorb(sid, senderContacts);
}

async function absorbGroupMetadata(sid, groupsBatch, socket = null) {
  const validMetas = (groupsBatch || []).filter(
    (meta) => meta && safeJid(meta.id) && meta.id.endsWith("@g.us"),
  );
  if (!validMetas.length) return;
  const byId = new Map(validMetas.map((meta) => [meta.id, meta]));
  const missingParents = [
    ...new Set(
      validMetas
        .map((m) => m.linkedParent)
        .filter(
          (pid) => safeJid(pid) && pid.endsWith("@g.us") && !byId.has(pid),
        ),
    ),
  ];
  const parentChatsByJid = new Map();
  if (missingParents.length) {
    for (const row of await chats
      .find({ sid, jid: { $in: missingParents } })
      .toArray()) {
      parentChatsByJid.set(row.jid, row);
    }
    if (socket) {
      for (const pid of missingParents.slice(0, 10)) {
        const cached = parentChatsByJid.get(pid);
        if (cached?.name && cached.name !== pid.split("@")[0]) continue;
        const parentMeta = await socket
          .groupMetadata(pid)
          .catch(() => socket.communityMetadata?.(pid).catch(() => undefined));
        if (parentMeta?.id) {
          byId.set(parentMeta.id, parentMeta);
          validMetas.push(parentMeta);
        }
      }
    }
  }
  const mappings = [];
  const participantContacts = [];
  const collectPair = (a, b) => {
    if (!a || !b) return;
    const normA = jidNormalizedUser(a);
    const normB = jidNormalizedUser(b);
    if (normA.endsWith("@lid") && normB.endsWith("@s.whatsapp.net"))
      mappings.push({ lid: normA, pn: normB });
    else if (normB.endsWith("@lid") && normA.endsWith("@s.whatsapp.net"))
      mappings.push({ lid: normB, pn: normA });
  };
  for (const meta of validMetas) {
    const rawSubject =
      typeof meta.subject === "string" ? meta.subject.trim() : "";
    const parentMeta = meta.linkedParent ? byId.get(meta.linkedParent) : null;
    const parentChat = meta.linkedParent
      ? parentChatsByJid.get(meta.linkedParent)
      : null;
    const parentSubject =
      (typeof parentMeta?.subject === "string" && parentMeta.subject.trim()) ||
      (typeof parentChat?.name === "string" &&
      parentChat.name !== meta.linkedParent?.split("@")[0]
        ? parentChat.name.trim()
        : "") ||
      "";
    let resolvedSubject = rawSubject || parentSubject;
    if (meta.isCommunityAnnounce && parentSubject) {
      resolvedSubject =
        !rawSubject ||
        ["announcements", "general"].includes(rawSubject.toLowerCase())
          ? parentSubject
          : `${parentSubject} · ${rawSubject}`;
    }
    const set = {};
    if (resolvedSubject) set.name = resolvedSubject.slice(0, 200);
    if (meta.linkedParent && safeJid(meta.linkedParent))
      set.linkedParent = meta.linkedParent;
    if (typeof meta.isCommunityAnnounce === "boolean")
      set.isCommunityAnnounce = meta.isCommunityAnnounce;
    const desc =
      typeof meta.desc === "string" && meta.desc.trim()
        ? meta.desc
        : parentMeta?.desc;
    if (typeof desc === "string") set.about = desc.slice(0, 4096);
    const count =
      (Number.isFinite(meta.size) && meta.size > 0 ? meta.size : 0) ||
      (Array.isArray(meta.participants) && meta.participants.length
        ? meta.participants.length
        : 0) ||
      (Number.isFinite(parentMeta?.size) && parentMeta.size > 0
        ? parentMeta.size
        : 0);
    if (count > 0) set.participantCount = count;
    if (Object.keys(set).length) {
      const setOnInsert = {
        sid,
        jid: meta.id,
        timestamp: 0,
        ...(!set.name ? { name: meta.id.split("@")[0] } : {}),
      };
      await chats.updateOne(
        { sid, jid: meta.id },
        { $set: set, $setOnInsert: setOnInsert },
        { upsert: true },
      );
    }
    collectPair(meta.owner, meta.ownerPn);
    collectPair(meta.subjectOwner, meta.subjectOwnerPn);
    collectPair(meta.descOwner, meta.descOwnerPn);
    collectPair(meta.author, meta.authorPn);
    if (Array.isArray(meta.participants)) {
      for (const p of meta.participants) {
        if (!p?.id) continue;
        collectPair(p.id, p.phoneNumber);
        collectPair(p.id, p.lid);
        const notify = [p.notify, p.verifiedName].find(
          (v) => typeof v === "string" && v.trim(),
        );
        const pn = p.phoneNumber?.endsWith("@s.whatsapp.net")
          ? p.phoneNumber
          : p.id?.endsWith("@s.whatsapp.net")
            ? p.id
            : undefined;
        if (notify || pn || p.lid) {
          participantContacts.push({
            id: p.id,
            ...(p.lid ? { lid: p.lid } : {}),
            ...(pn ? { phoneNumber: pn } : {}),
            ...(notify ? { notify: notify.trim() } : {}),
            groupOnly: true,
          });
        }
      }
    }
  }
  if (mappings.length) await directory.map(sid, mappings);
  if (participantContacts.length)
    await directory.absorb(sid, participantContacts);
}

async function refreshGroupSubjects(sid, socket, groupJids, force = false) {
  const targets = [
    ...new Set(
      (groupJids || []).filter((jid) => safeJid(jid) && jid.endsWith("@g.us")),
    ),
  ];
  if (!targets.length) return;
  const now = Date.now();
  const lastAll = allGroupsSyncLocks.get(sid) || 0;
  if (now - lastAll >= 10 * 60 * 1000) {
    allGroupsSyncLocks.set(sid, now);
    const [grpRes, commRes] = await Promise.allSettled([
      socket.groupFetchAllParticipating(),
      typeof socket.communityFetchAllParticipating === "function"
        ? socket.communityFetchAllParticipating()
        : Promise.resolve({}),
    ]);
    const combined = [
      ...(grpRes.status === "fulfilled"
        ? Object.values(grpRes.value || {})
        : []),
      ...(commRes.status === "fulfilled"
        ? Object.values(commRes.value || {})
        : []),
    ];
    if (combined.length) {
      await absorbGroupMetadata(sid, combined, socket);
      for (const m of combined) {
        if (m?.id && typeof m.subject === "string" && m.subject.trim()) {
          groupMetadataLocks.set(`${sid}:${m.id}`, {
            at: Date.now(),
            ok: true,
          });
        }
      }
    }
  }
  const existingRows = await chats
    .find({ sid, jid: { $in: targets } })
    .toArray();
  const byJid = new Map(existingRows.map((r) => [r.jid, r]));
  const remaining = force
    ? targets
    : targets.filter((jid) => {
        const c = byJid.get(jid);
        return !c?.name || c.name === jid.split("@")[0] || !c?.participantCount;
      });
  for (const jid of remaining.slice(0, 15)) {
    const key = `${sid}:${jid}`;
    const prev = groupMetadataLocks.get(key);
    const ttl = prev?.ok ? 15 * 60 * 1000 : 60 * 1000;
    if (!force && prev && Date.now() - prev.at < ttl) continue;
    try {
      const meta = await socket
        .groupMetadata(jid)
        .catch(() => socket.communityMetadata?.(jid));
      if (meta) {
        await absorbGroupMetadata(sid, [meta], socket);
        groupMetadataLocks.set(key, { at: Date.now(), ok: true });
      } else {
        groupMetadataLocks.set(key, { at: Date.now(), ok: false });
      }
    } catch {
      groupMetadataLocks.set(key, { at: Date.now(), ok: false });
    }
  }
}

async function refreshProfilePhotos(sid, socket, jids) {
  const targets = [
    ...new Set(
      (jids || []).filter((jid) => safeJid(jid) && !jid.endsWith("@lid")),
    ),
  ].slice(0, 20);
  const worker = async (jid) => {
    const key = `${sid}:${jid}`;
    const prev = profilePhotoLocks.get(key);
    const ttl = prev?.ok ? 6 * 60 * 60 * 1000 : 90 * 1000;
    if (prev && Date.now() - prev.at < ttl) return;
    profilePhotoLocks.set(key, { at: Date.now(), ok: false });
    try {
      let profilePicUrl = await socket
        .profilePictureUrl(jid, "preview", 2500)
        .catch(() => undefined);
      if (!profilePicUrl && jid.endsWith("@g.us")) {
        const chatRow = await chats.findOne({ sid, jid });
        if (chatRow?.linkedParent && safeJid(chatRow.linkedParent)) {
          profilePicUrl = await socket
            .profilePictureUrl(chatRow.linkedParent, "preview", 2500)
            .catch(() => undefined);
        }
      }
      if (
        typeof profilePicUrl === "string" &&
        /^https:\/\//i.test(profilePicUrl)
      ) {
        profilePhotoLocks.set(key, { at: Date.now(), ok: true });
        const profilePicFetchedAt = new Date();
        if (jid.endsWith("@g.us")) {
          await chats.updateOne(
            { sid, jid },
            {
              $set: { profilePicUrl, profilePicFetchedAt },
              $setOnInsert: { sid, jid, name: jid.split("@")[0], timestamp: 0 },
            },
            { upsert: true },
          );
        } else {
          const digits = jid.split("@")[0].split(":")[0];
          const pnJid = `${digits}@s.whatsapp.net`;
          const plusPhone = `+${digits}`;
          await contacts.updateOne(
            { sid, jid },
            {
              $set: { phoneNumber: pnJid, profilePicUrl, profilePicFetchedAt },
              $setOnInsert: { sid, jid },
            },
            { upsert: true },
          );
          await contacts.updateMany(
            { sid, phoneNumber: { $in: [pnJid, plusPhone] } },
            {
              $set: { phoneNumber: pnJid, profilePicUrl, profilePicFetchedAt },
            },
          );
        }
      }
    } catch {
      /* Private, missing or temporarily unavailable photos retain the initials fallback. */
    }
  };
  for (let i = 0; i < targets.length; i += 4) {
    await Promise.allSettled(targets.slice(i, i + 4).map(worker));
  }
}

async function requestGroupHistoryBackfill(
  sid,
  socket,
  jid,
  allRows,
  missingRows,
) {
  const lockKey = `${sid}:${jid}`;
  const last = historyBackfillLocks.get(lockKey) || 0;
  if (Date.now() - last < 45 * 1000) return false;
  historyBackfillLocks.set(lockKey, Date.now());
  try {
    if (
      typeof socket.sendPeerDataOperationMessage === "function" &&
      missingRows.length
    ) {
      await socket
        .sendPeerDataOperationMessage({
          placeholderMessageResendRequest: missingRows.slice(-30).map((m) => ({
            messageKey: {
              remoteJid: jid,
              fromMe: Boolean(m.fromMe),
              id: m.messageId,
            },
          })),
          peerDataOperationRequestType:
            proto.Message.PeerDataOperationRequestType
              .PLACEHOLDER_MESSAGE_RESEND,
        })
        .catch(() => {});
    }
    if (typeof socket.fetchMessageHistory === "function" && allRows.length) {
      const newest = allRows[allRows.length - 1];
      await socket
        .fetchMessageHistory(
          50,
          {
            remoteJid: jid,
            fromMe: Boolean(newest.fromMe),
            id: newest.messageId,
          },
          Number(newest.timestamp || Math.floor(Date.now() / 1000)) * 1000,
        )
        .catch(() => {});
    }
    return true;
  } catch {
    return false;
  }
}

async function storedAliases(sid, jids) {
  const prefix = `${sid}:lid-mapping:`;
  const keys = new Map();
  for (const jid of jids) {
    if (!directJid(jid)) continue;
    const lid = jid.endsWith("@lid");
    keys.set(
      prefix + jidNormalizedUser(jid).split("@")[0] + (lid ? "_reverse" : ""),
      jid,
    );
  }
  const aliases = new Map();
  if (!keys.size) return aliases;
  for (const row of await auth
    .find({ _id: { $in: [...keys.keys()] } })
    .toArray()) {
    const jid = keys.get(row._id);
    let value;
    try {
      value = JSON.parse(
        unseal(row.value, encryptionKey, row._id),
        BufferJSON.reviver,
      );
    } catch {
      continue;
    } // A damaged mapping must not prevent the rest of the inbox from loading.
    if (typeof value === "string" && /^\d+$/.test(value)) {
      aliases.set(
        jid,
        `${value}@${jid.endsWith("@lid") ? "s.whatsapp.net" : "lid"}`,
      );
    }
  }
  return aliases;
}

async function conversationAliases(sid, jid) {
  const aliases = await directory.conversationAliases(sid, jid);
  const recovered = (await storedAliases(sid, [jid])).get(jid);
  if (!recovered) return aliases;
  return [
    ...new Set([
      ...aliases,
      ...(await directory.conversationAliases(sid, recovered)),
    ]),
  ];
}

async function stop(sid) {
  const state = live.get(sid);
  live.delete(sid);
  if (state) {
    clearTimeout(state.timer);
    clearTimeout(state.expiry);
    state.socket?.end(new Error("Session stopped"));
  }
}
async function checkSessionAccess(sid) {
  try {
    if (await isSessionOwnerActive(db, sid)) return true;
  } catch (error) {
    await stop(sid);
    throw error;
  }
  await stop(sid);
  await connections.updateOne(
    { _id: sid },
    {
      $set: {
        desired: false,
        status: "disconnected",
        error:
          "WhatsApp sync stopped because the CRM user or company is no longer active.",
      },
    },
  );
  return false;
}
async function retryConnection(sid, company, owner, attempt, delay) {
  await stop(sid);
  const row = await connections.findOne({ _id: sid });
  if (!row?.desired) return;
  const placeholder = { status: "reconnecting", attempt };
  live.set(sid, placeholder);
  await connections.updateOne(
    { _id: sid },
    { $set: { status: "reconnecting", error: null } },
  );
  placeholder.timer = setTimeout(
    () =>
      serialized(sid, async () => {
        if (live.get(sid) !== placeholder) return;
        live.delete(sid);
        if (await connections.findOne({ _id: sid, desired: true }))
          await connect(sid, company, owner, attempt);
      }).catch(() => {}),
    delay,
  );
}
// Reconnect fast for already-linked accounts: first retry is near-instant, then gentle backoff (max 15s).
const pairingTimeout = 45000;
const retryDelay = (attempt) =>
  attempt <= 1 ? 300 : Math.min(15000, 1000 * 2 ** Math.min(attempt - 1, 4));
async function connect(sid, company, owner, attempt = 0) {
  if (!(await checkSessionAccess(sid)))
    throw fail(403, "An active company account is required");
  if (live.has(sid)) return;
  const state = { status: "connecting", qr: null, qrExpiresAt: null, attempt };
  const failLink = async (error) => {
    await stop(sid);
    await connections.updateOne(
      { _id: sid },
      { $set: { status: "error", desired: false, error } },
    );
  };
  const failPairing = async () => {
    await stop(sid);
    await auth.deleteMany({ sid });
    await connections.updateOne(
      { _id: sid },
      {
        $set: {
          status: "error",
          desired: false,
          error:
            "WhatsApp did not finish linking this device. Select Connect WhatsApp to scan a fresh QR code.",
        },
        $unset: { pairingStartedAt: "" },
      },
    );
  };
  const recover = async () => {
    if (
      state.paired &&
      !state.restoring &&
      Date.now() >= state.pairingDeadline
    ) {
      await failPairing();
    } else if (state.restoring || state.paired) {
      await retryConnection(
        sid,
        company,
        owner,
        state.attempt + 1,
        retryDelay(state.attempt + 1),
      );
    } else {
      await failLink(
        "Could not prepare a WhatsApp QR code, or the code expired. Select Connect WhatsApp to try again.",
      );
    }
  };
  const watchConnection = (delay) => {
    clearTimeout(state.timer);
    const timer = setTimeout(
      () =>
        serialized(sid, async () => {
          if (
            live.get(sid) === state &&
            state.timer === timer &&
            state.status !== "connected"
          )
            await recover();
        }).catch(() => {}),
      delay,
    );
    state.timer = timer;
  };
  live.set(sid, state);
  try {
    const connection = await connections.findOne({ _id: sid });
    state.restoring = Boolean(connection?.phone);
    await connections.updateOne(
      { _id: sid },
      {
        $set: {
          company,
          owner,
          desired: true,
          status: "connecting",
          error: null,
        },
      },
      { upsert: true },
    );
    const stored = await authState(sid);
    if (live.get(sid) !== state) return;
    // One-time repair: replay contact snapshots, since an earlier history batch
    // with name: undefined could erase a saved name. Keep encryption/Signal keys.
    state.paired = Boolean(stored.state.creds.me?.id);
    if (state.paired && !state.restoring) {
      const startedAt = connection?.pairingStartedAt ?? new Date();
      state.pairingDeadline = Number(startedAt) + pairingTimeout;
      if (Date.now() >= state.pairingDeadline) {
        await failPairing();
        return;
      }
      state.status = "pairing";
      if (!connection?.pairingStartedAt) {
        await connections.updateOne(
          { _id: sid },
          { $set: { pairingStartedAt: startedAt } },
        );
      }
    }
    if (state.restoring && !state.paired) {
      await failLink(
        "Saved WhatsApp session is unavailable. Disconnect and link your account again.",
      );
      return;
    }
    if (
      stored.state.creds.myAppStateKeyId &&
      connection?.contactNamesRepair !== 1
    ) {
      await stored.state.keys.set({
        "app-state-sync-version": Object.fromEntries(
          [
            "critical_block",
            "critical_unblock_low",
            "regular_low",
            "regular_high",
            "regular",
          ].map((name) => [name, null]),
        ),
      });
      await connections.updateOne(
        { _id: sid },
        { $set: { contactNamesRepair: 1 } },
      );
    }
    const version = await getWebVersion();
    const socket = makeWASocket({
      version,
      auth: stored.state,
      logger,
      browser: Browsers.ubuntu("Xonier CRM"),
      syncFullHistory: true,
      markOnlineOnConnect: false,
      getMessage: async () => undefined,
    });
    state.socket = socket;
    watchConnection(
      state.status === "pairing"
        ? Math.max(0, state.pairingDeadline - Date.now())
        : 15000,
    );
    const guarded =
      (fn) =>
      (...args) =>
        serialized(sid, async () => {
          if (live.get(sid) === state && (await checkSessionAccess(sid)))
            await fn(...args);
        }).catch(() =>
          serialized(sid, async () => {
            if (live.get(sid) === state) await recover();
          }).catch(() => {}),
        );
    socket.ev.on("creds.update", guarded(stored.save));
    socket.ev.on(
      "connection.update",
      guarded(async (update) => {
        if (update.isNewLogin && !state.restoring) {
          state.paired = true;
          state.status = "pairing";
          state.qr = null;
          clearTimeout(state.expiry);
          const startedAt = new Date();
          state.pairingDeadline = Number(startedAt) + pairingTimeout;
          await connections.updateOne(
            { _id: sid },
            { $set: { pairingStartedAt: startedAt } },
          );
          watchConnection(Math.max(0, state.pairingDeadline - Date.now()));
        }
        if (update.qr) {
          if (state.restoring) {
            await failLink(
              "WhatsApp requires a new link. Disconnect and link your account again.",
            );
            return;
          }
          // Baileys rotates the initial QR after 60s and subsequent codes after 20s.
          const qrLifetime = state.qrExpiresAt ? 18000 : 58000;
          watchConnection(qrLifetime + 7000);
          state.qr = await QRCode.toDataURL(update.qr, {
            width: 300,
            margin: 2,
          });
          state.qrExpiresAt = Date.now() + qrLifetime;
          state.status = "qr";
          clearTimeout(state.expiry);
          state.expiry = setTimeout(() => {
            state.qr = null;
          }, qrLifetime);
        }
        if (update.connection === "open") {
          state.qr = null;
          clearTimeout(state.timer);
          clearTimeout(state.expiry);
          const phone = socket.user?.id?.split(":")[0]?.split("@")[0];
          const previousAccount = await connections.findOne({ _id: sid });
          if (previousAccount?.phone && previousAccount.phone !== phone) {
            await socket.logout();
            await stop(sid);
            await auth.deleteMany({ sid });
            await connections.updateOne(
              { _id: sid },
              {
                $set: {
                  status: "error",
                  desired: false,
                  error:
                    "Disconnect the previous account before linking a different number.",
                },
              },
            );
            return;
          }
          try {
            await connections.updateOne(
              { _id: sid },
              {
                $set: {
                  phone,
                  status: "connected",
                  error: null,
                  linkedAt: new Date(),
                },
                $unset: { pairingStartedAt: "" },
              },
            );
          } catch (error) {
            if (error.code !== 11000) throw error;
            await socket.logout();
            await stop(sid);
            await Promise.all([
              auth.deleteMany({ sid }),
              contacts.deleteMany({ sid }),
              chats.deleteMany({ sid }),
              messages.deleteMany({ sid }),
            ]);
            await connections.updateOne(
              { _id: sid },
              {
                $set: {
                  status: "error",
                  desired: false,
                  error:
                    "This WhatsApp number is already connected to another CRM user.",
                },
              },
            );
            return;
          }
          state.status = "connected";
          state.paired = true;
          state.restoring = true;
          state.attempt = 0;
          // Do not await here: app-state resync emits events handled by this same session queue.
          socket
            .resyncAppState(
              [
                "critical_block",
                "critical_unblock_low",
                "regular_low",
                "regular_high",
                "regular",
              ],
              true,
            )
            .catch(() => {});
          void socket.groupFetchAllParticipating().catch(() => {});
          if (typeof socket.communityFetchAllParticipating === "function") {
            void socket.communityFetchAllParticipating().catch(() => {});
          }
        }
        if (update.connection === "close") {
          const code = update.lastDisconnect?.error?.output?.statusCode;
          if (code === 405 && webVersion === version) refreshWebVersionAt = 0;
          if (code === DisconnectReason.loggedOut) {
            if (state.paired && !state.restoring) {
              await failPairing();
              return;
            }
            await stop(sid);
            await auth.deleteMany({ sid });
            await connections.updateOne(
              { _id: sid },
              {
                $set: {
                  status: "error",
                  desired: false,
                  error:
                    "WhatsApp ended this linked-device session. Disconnect and link your account again.",
                },
              },
            );
            return;
          }
          if (
            code === DisconnectReason.restartRequired &&
            (state.paired || state.restoring) &&
            (state.restoring || Date.now() < state.pairingDeadline)
          ) {
            await retryConnection(sid, company, owner, state.attempt + 1, 300);
          } else {
            await recover();
          }
        }
      }),
    );
    socket.ev.on(
      "messages.upsert",
      guarded(async ({ messages: batch }) => saveMessages(sid, batch)),
    );
    socket.ev.on(
      "messages.reaction",
      guarded(async (batch) => {
        for (const { key, reaction } of batch) {
          if (!key?.id || !safeJid(key.remoteJid)) continue;
          const author = jidNormalizedUser(
            reaction.key?.participant || reaction.key?.remoteJid || "",
          );
          if (!reaction.key?.fromMe && !safeJid(author)) continue;
          const field = reaction.key?.fromMe
            ? "myReaction"
            : `reactions.${Buffer.from(author).toString("base64url")}`;
          const emoji =
            typeof reaction.text === "string" ? reaction.text.slice(0, 32) : "";
          const aliases = await conversationAliases(sid, key.remoteJid);
          await messages.updateMany(
            { sid, jid: { $in: aliases }, messageId: key.id },
            emoji ? { $set: { [field]: emoji } } : { $unset: { [field]: "" } },
          );
        }
      }),
    );
    socket.ev.on(
      "contacts.upsert",
      guarded(async (batch) => {
        await directory.absorb(sid, batch);
        void refreshProfilePhotos(
          sid,
          socket,
          batch
            .slice(0, 20)
            .flatMap((contact) => [contact.id, contact.phoneNumber]),
        );
      }),
    );
    socket.ev.on(
      "contacts.update",
      guarded(async (batch) => {
        await directory.absorb(sid, batch);
        void refreshProfilePhotos(
          sid,
          socket,
          batch
            .slice(0, 20)
            .flatMap((contact) => [contact.id, contact.phoneNumber]),
        );
      }),
    );
    socket.ev.on(
      "lid-mapping.update",
      guarded((mapping) => directory.map(sid, [mapping])),
    );
    socket.ev.on(
      "messaging-history.set",
      guarded(
        async ({
          chats: batch,
          contacts: people,
          lidPnMappings,
          messages: history,
        }) => {
          if (batch?.length) {
            const rows = batch.filter((chat) => safeJid(chat.id));
            for (let offset = 0; offset < rows.length; offset += 200) {
              await chats.bulkWrite(
                rows.slice(offset, offset + 200).map((chat) => {
                  const subject = chat.name || chat.subject;
                  return {
                    updateOne: {
                      filter: { sid, jid: chat.id },
                      update: {
                        ...(subject || Number.isFinite(chat.unreadCount)
                          ? {
                              $set: {
                                ...(subject ? { name: subject } : {}),
                                ...(Number.isFinite(chat.unreadCount)
                                  ? {
                                      unreadCount: Math.max(
                                        0,
                                        chat.unreadCount,
                                      ),
                                    }
                                  : {}),
                              },
                            }
                          : {}),
                        $setOnInsert: { sid, jid: chat.id, timestamp: 0 },
                      },
                      upsert: true,
                    },
                  };
                }),
              );
            }
          }
          if (!(await checkSessionAccess(sid))) return;
          await saveMessages(sid, history || []);
          if (!(await checkSessionAccess(sid))) return;
          await directory.absorb(sid, people);
          await directory.map(sid, lidPnMappings);
          void refreshProfilePhotos(
            sid,
            socket,
            (people || [])
              .slice(0, 20)
              .flatMap((contact) => [contact.id, contact.phoneNumber]),
          );
        },
      ),
    );
    socket.ev.on(
      "chats.upsert",
      guarded(async (batch) => {
        for (const chat of batch)
          if (safeJid(chat.id)) {
            const subject = chat.name || chat.subject;
            const set = {};
            if (subject) set.name = subject;
            if (Number.isFinite(chat.unreadCount))
              set.unreadCount = Math.max(0, chat.unreadCount);
            if (Object.keys(set).length)
              await chats.updateOne(
                { sid, jid: chat.id },
                {
                  $set: set,
                  $setOnInsert: { sid, jid: chat.id, timestamp: 0 },
                },
                { upsert: true },
              );
          }
      }),
    );
    socket.ev.on(
      "chats.update",
      guarded(async (batch) => {
        for (const chat of batch)
          if (safeJid(chat.id)) {
            const subject = chat.name || chat.subject;
            const set = {};
            if (subject) set.name = subject;
            if (Number.isFinite(chat.unreadCount))
              set.unreadCount = Math.max(0, chat.unreadCount);
            if (Object.keys(set).length)
              await chats.updateOne(
                { sid, jid: chat.id },
                {
                  $set: set,
                  $setOnInsert: { sid, jid: chat.id, timestamp: 0 },
                },
                { upsert: true },
              );
          }
      }),
    );
    socket.ev.on(
      "groups.upsert",
      guarded(async (batch) => {
        try {
          await absorbGroupMetadata(sid, batch, null);
        } catch {
          /* Do not drop session on group metadata errors. */
        }
        void refreshProfilePhotos(
          sid,
          socket,
          batch.slice(0, 20).map((g) => g?.id),
        );
      }),
    );
    socket.ev.on(
      "groups.update",
      guarded(async (batch) => {
        try {
          await absorbGroupMetadata(sid, batch, null);
        } catch {
          /* Do not drop session on group metadata errors. */
        }
        void refreshProfilePhotos(
          sid,
          socket,
          batch.slice(0, 20).map((g) => g?.id),
        );
      }),
    );
    socket.ev.on(
      "messages.update",
      guarded(async (batch) => {
        for (const { key, update } of batch) {
          if (!safeJid(key.remoteJid) || !key.id) continue;
          const jid = jidNormalizedUser(key.remoteJid);
          const aliases = new Set([
            key.remoteJid,
            ...(await directory.conversationAliases(sid, jid)),
          ]);
          if (directJid(jid)) {
            const mapping = socket.signalRepository.lidMapping;
            const alternate = jid.endsWith("@lid")
              ? await mapping.getPNForLID(jid)
              : await mapping.getLIDForPN(jid);
            if (directJid(alternate)) aliases.add(jidNormalizedUser(alternate));
            if (directJid(key.remoteJidAlt))
              aliases.add(jidNormalizedUser(key.remoteJidAlt));
          }
          const filter = {
            sid,
            jid: { $in: [...aliases] },
            messageId: key.id,
            fromMe: Boolean(key.fromMe),
          };
          if (update.message) {
            const editedContent = normalizeMessageContent(update.message) || {};
            const docMsg =
              editedContent.documentMessage ||
              editedContent.documentWithCaptionMessage?.message
                ?.documentMessage;
            const editedText =
              editedContent.conversation ||
              editedContent.extendedTextMessage?.text ||
              editedContent.imageMessage?.caption ||
              editedContent.videoMessage?.caption ||
              docMsg?.caption ||
              "";
            if (editedText) {
              const editTs = Number(
                update.messageTimestamp || Math.floor(Date.now() / 1000),
              );
              await messages.updateMany(filter, {
                $set: {
                  text: editedText.slice(0, 65536),
                  edited: true,
                  editedAt: editTs,
                },
              });
            }
          }
          const status = update.status;
          if (
            !Number.isInteger(status) ||
            status < 0 ||
            status > 5 ||
            status === 1
          )
            continue;
          if (status === 0) {
            await messages.updateMany(
              { ...filter, status: { $lte: 1 } },
              { $set: { status } },
            );
          } else {
            await messages.updateMany(filter, { $max: { status } });
          }
        }
      }),
    );
  } catch {
    await recover();
    throw fail(503, "Unable to start WhatsApp connection");
  }
}
const rates = new Map();
function limit(key, max) {
  const now = Date.now();
  if (rates.size > 10000)
    for (const [id, row] of rates) if (row.until < now) rates.delete(id);
  const row = rates.get(key);
  if (!row || row.until < now) {
    rates.set(key, { count: 1, until: now + 60000 });
    return;
  }
  if (++row.count > max)
    throw fail(429, "Too many requests. Please wait a minute.");
}
async function readBody(req, maxBytes = 20000) {
  let size = 0;
  const parts = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes)
      throw fail(413, "Message or attachment is too large (max 16 MB)");
    parts.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString() || "{}");
  } catch {
    throw fail(400, "Invalid JSON");
  }
}
function connectionView(row, own = false) {
  if (!row) return { status: "disconnected", groupSupport: 2 };
  const state = live.get(row._id);
  return {
    owner: row.owner,
    ownerName: row.ownerName,
    phone: row.phone,
    status:
      row.desired && row.pairingStartedAt && state?.status !== "connected"
        ? "pairing"
        : state?.status || row.status,
    error: row.error,
    groupSupport: 2,
    ...(own && state?.qr && state.qrExpiresAt > Date.now()
      ? { qr: state.qr, qrExpiresAt: state.qrExpiresAt }
      : {}),
  };
}
const server = http.createServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  try {
    let actor;
    try {
      actor = verifyTicket(
        req.headers.authorization?.replace(/^Bearer /, ""),
        secret,
      );
    } catch {
      throw fail(401, "Unauthorized");
    }
    const url = new URL(req.url, "http://localhost");
    const sid = scope(actor, url.searchParams.get("owner") || actor.user);
    limit(`${sid}:read`, 180);
    let data;
    if (req.method === "GET" && url.pathname === "/connections") {
      const filter = actor.admin
        ? { company: actor.company }
        : { company: actor.company, owner: actor.user };
      data = {
        admin: actor.admin,
        currentUser: actor.user,
        connections: (await connections.find(filter).toArray()).map((row) =>
          connectionView(row),
        ),
      };
    } else if (req.method === "GET" && url.pathname === "/connection") {
      data = connectionView(
        await connections.findOne({ _id: scope(actor) }),
        true,
      );
    } else if (req.method === "GET" && url.pathname === "/profile") {
      const jid = url.searchParams.get("jid");
      if (!safeJid(jid)) throw fail(400, "Invalid WhatsApp profile");
      const state = live.get(sid);
      if (jid.endsWith("@g.us")) {
        let chat = await chats.findOne({ sid, jid });
        let profilePicUrl = chat?.profilePicUrl || null;
        let about = typeof chat?.about === "string" ? chat.about : null;
        let participantCount = Number.isFinite(chat?.participantCount)
          ? chat.participantCount
          : null;
        let participants = [];
        if (state?.socket && state.status === "connected") {
          try {
            const [directPhoto, meta] = await Promise.all([
              state.socket
                .profilePictureUrl(jid, "image", 5000)
                .catch(() =>
                  state.socket
                    .profilePictureUrl(jid, "preview", 5000)
                    .catch(() => undefined),
                ),
              state.socket
                .groupMetadata(jid)
                .catch(() =>
                  state.socket.communityMetadata?.(jid).catch(() => undefined),
                ),
            ]);
            if (meta) {
              await absorbGroupMetadata(sid, [meta], state.socket);
              chat = await chats.findOne({ sid, jid });
            }
            let photo = directPhoto;
            const parentJid = meta?.linkedParent || chat?.linkedParent;
            if (!photo && parentJid && safeJid(parentJid)) {
              photo = await state.socket
                .profilePictureUrl(parentJid, "image", 5000)
                .catch(() =>
                  state.socket
                    .profilePictureUrl(parentJid, "preview", 5000)
                    .catch(() => undefined),
                );
            }
            if (photo) {
              profilePicUrl = photo;
              await chats.updateOne(
                { sid, jid },
                {
                  $set: { profilePicUrl, profilePicFetchedAt: new Date() },
                  $setOnInsert: {
                    sid,
                    jid,
                    name: jid.split("@")[0],
                    timestamp: 0,
                  },
                },
                { upsert: true },
              );
            }
            if (typeof chat?.about === "string" && chat.about)
              about = chat.about;
            if (
              Number.isFinite(chat?.participantCount) &&
              chat.participantCount > 0
            )
              participantCount = chat.participantCount;
            if (
              meta &&
              Array.isArray(meta.participants) &&
              meta.participants.length
            ) {
              const pJids = meta.participants.map((p) => p?.id).filter(Boolean);
              const lidIds = pJids.filter((id) => id.endsWith("@lid"));
              const pPhones = await storedAliases(sid, lidIds);
              if (
                lidIds.length &&
                state.socket.signalRepository?.lidMapping?.getPNsForLIDs
              ) {
                const livePairs = await state.socket.signalRepository.lidMapping
                  .getPNsForLIDs(lidIds)
                  .catch(() => null);
                for (const pair of livePairs || []) {
                  if (pair?.lid && pair?.pn)
                    pPhones.set(
                      jidNormalizedUser(pair.lid),
                      jidNormalizedUser(pair.pn),
                    );
                }
              }
              const resolved = await directory.resolveSenders(
                sid,
                pJids,
                pPhones,
              );
              participants = meta.participants.slice(0, 250).map((p) => {
                const info = resolved.get(p.id) || {};
                const phone =
                  phoneFromJid(p.phoneNumber) ||
                  info.phone ||
                  phoneFromJid(p.id) ||
                  null;
                return {
                  jid: p.id,
                  phone,
                  name:
                    info.savedName ||
                    p.notify ||
                    p.name ||
                    info.pushName ||
                    null,
                  admin: p.admin || null,
                };
              });
            }
          } catch {
            /* Return cached group details when unavailable. */
          }
        }
        const legacyId = jid.split("@")[0];
        const groupName =
          typeof chat?.name === "string" && chat.name !== legacyId
            ? chat.name
            : "WhatsApp group";
        data = {
          jid,
          name: groupName,
          phone: participantCount
            ? `${participantCount} participants`
            : "Group conversation",
          profilePicUrl,
          about,
          isGroup: true,
          participantCount,
          ...(participants.length ? { participants } : {}),
        };
      } else {
        const aliases = await directory.conversationAliases(sid, jid);
        const targetJid =
          aliases.find((alias) => alias.endsWith("@s.whatsapp.net")) || jid;
        const [contact, chat] = await Promise.all([
          contacts.findOne({ sid, jid: { $in: aliases } }),
          chats.findOne({ sid, jid: { $in: aliases } }),
        ]);
        let profilePicUrl = contact?.profilePicUrl || null;
        let about = typeof contact?.about === "string" ? contact.about : null;
        if (state?.socket && state.status === "connected") {
          try {
            const [photo, statuses] = await Promise.all([
              state.socket
                .profilePictureUrl(targetJid, "image", 5000)
                .catch(() => undefined),
              state.socket.fetchStatus(targetJid).catch(() => undefined),
            ]);
            if (photo) profilePicUrl = photo;
            const status = statuses?.find(
              (item) => item.id === targetJid,
            )?.status;
            if (typeof status === "string") about = status || null;
            const pnJid = pnJidFromValue(targetJid);
            const plusPhone = phoneFromJid(targetJid);
            const profilePicFetchedAt = new Date();
            await contacts.updateOne(
              { sid, jid: targetJid },
              {
                $set: {
                  ...(pnJid ? { phoneNumber: pnJid } : {}),
                  ...(profilePicUrl
                    ? { profilePicUrl, profilePicFetchedAt }
                    : {}),
                  ...(about !== null ? { about } : {}),
                },
                $setOnInsert: { sid, jid: targetJid },
              },
              { upsert: true },
            );
            if (pnJid)
              await contacts.updateMany(
                {
                  sid,
                  phoneNumber: {
                    $in: [pnJid, ...(plusPhone ? [plusPhone] : [])],
                  },
                },
                {
                  $set: {
                    phoneNumber: pnJid,
                    ...(profilePicUrl
                      ? { profilePicUrl, profilePicFetchedAt }
                      : {}),
                    ...(about !== null ? { about } : {}),
                  },
                },
              );
          } catch {
            /* Return cached profile details when WhatsApp does not share them. */
          }
        }
        data = {
          jid,
          name:
            contact?.name ||
            chat?.name ||
            phoneFromJid(targetJid) ||
            "WhatsApp contact",
          phone: phoneFromJid(contact?.phoneNumber) || phoneFromJid(targetJid),
          profilePicUrl,
          about,
        };
      }
    } else if (req.method === "POST" && url.pathname === "/connect") {
      limit(`${scope(actor)}:connect`, 6);
      const body = await readBody(req);
      if (body.consent !== true)
        throw fail(
          400,
          "Confirm company visibility before connecting WhatsApp",
        );
      await serialized(scope(actor), async () => {
        const row = await connections.findOne({ _id: scope(actor) });
        if (row?.phone && !row.desired)
          throw fail(
            409,
            "Disconnect the saved WhatsApp account before linking again.",
          );
        await connect(scope(actor), actor.company, actor.user);
        await connections.updateOne(
          { _id: scope(actor) },
          {
            $set: {
              ownerName: String(actor.name || "").slice(0, 100),
              consentAt: new Date(),
            },
          },
        );
      });
      data = { status: "connecting" };
    } else if (req.method === "DELETE" && url.pathname === "/connection") {
      await serialized(sid, async () => {
        const state = live.get(sid);
        if (state?.socket && state.status === "connected")
          await state.socket.logout().catch(() => {});
        await stop(sid);
        // Delete copied chats too, preventing a subsequently linked number from seeing the former account's history.
        await Promise.all([
          auth.deleteMany({ sid }),
          contacts.deleteMany({ sid }),
          chats.deleteMany({ sid }),
          messages.deleteMany({ sid }),
          sends.deleteMany({ sid }),
        ]);
        await connections.deleteOne({ _id: sid });
      });
      data = { success: true };
    } else if (req.method === "GET" && url.pathname === "/chats") {
      data = await chats
        .find({ sid }, { projection: { _id: 0, sid: 0 } })
        .sort({ timestamp: -1 })
        .limit(1000)
        .toArray();
      const phones = await storedAliases(
        sid,
        data.map((chat) => chat.jid).filter((jid) => jid.endsWith("@lid")),
      );
      const state = live.get(sid);
      if (state?.socket && state.status === "connected") {
        const groupsNeedingMeta = data
          .filter(
            (chat) =>
              chat.jid.endsWith("@g.us") &&
              (!chat.name ||
                chat.name === chat.jid.split("@")[0] ||
                !chat.participantCount),
          )
          .map((chat) => chat.jid);
        if (groupsNeedingMeta.length)
          void refreshGroupSubjects(sid, state.socket, groupsNeedingMeta);
        void refreshProfilePhotos(
          sid,
          state.socket,
          data.slice(0, 30).flatMap((chat) => [chat.jid, phones.get(chat.jid)]),
        );
      }
      data = mergeChatAliases(
        await directory.decorate(sid, data, phones),
      ).slice(0, 200);
    } else if (req.method === "POST" && url.pathname === "/chats/read") {
      const body = await readBody(req);
      if (!safeJid(body.jid)) throw fail(400, "Invalid conversation");
      const state = live.get(sid);
      if (state?.socket && state.status === "connected") {
        const aliases = await conversationAliases(sid, body.jid);
        const recent = await messages
          .find({ sid, jid: { $in: aliases }, fromMe: false })
          .sort({ timestamp: -1 })
          .limit(100)
          .toArray();
        if (recent.length)
          await state.socket.readMessages(
            recent.map((message) => ({
              remoteJid: message.jid,
              id: message.messageId,
              fromMe: false,
            })),
          );
      }
      await chats.updateMany(
        { sid, jid: { $in: await conversationAliases(sid, body.jid) } },
        { $set: { unreadCount: 0 } },
      );
      data = { success: true };
    } else if (req.method === "GET" && url.pathname === "/contacts") {
      const q = (url.searchParams.get("q") || "").trim();
      if (q.length === 1) {
        data = [];
      } else {
        // Empty query returns the full saved-contact list (for browsing); otherwise search by name/number.
        const esc = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const filter = q
          ? {
              sid,
              $or: [
                { name: { $regex: esc, $options: "i" } },
                { jid: { $regex: esc } },
                { phoneNumber: { $regex: esc } },
              ],
            }
          : {
              sid,
              $or: [
                { name: { $type: "string", $ne: "" } },
                { groupOnly: { $ne: true } },
              ],
            };
        const rows = await contacts
          .find(filter, { projection: { _id: 0, sid: 0 } })
          .limit(q ? 120 : 5000)
          .toArray();
        const phones = await storedAliases(
          sid,
          rows.map((c) => c.jid).filter((jid) => jid.endsWith("@lid")),
        );
        const state = live.get(sid);
        if (state?.socket && state.status === "connected")
          void refreshProfilePhotos(
            sid,
            state.socket,
            rows
              .slice(0, 50)
              .flatMap((contact) => [
                contact.jid,
                contact.phoneNumber,
                phones.get(contact.jid),
              ]),
          );
        const seen = new Map();
        for (const c of rows) {
          const pnJid =
            c.phoneNumber ||
            phones.get(c.jid) ||
            (phoneFromJid(c.jid) ? c.jid : null);
          const phone = phoneFromJid(pnJid) || phoneFromJid(c.jid) || null;
          const jid = pnJid || c.jid;
          const name =
            typeof c.name === "string" && c.name.trim() ? c.name.trim() : null;
          if (!name && !phone) continue;
          const prev = seen.get(jid);
          const profilePicUrl = c.profilePicUrl || prev?.profilePicUrl || null;
          if (
            !prev ||
            (!prev.name && name) ||
            (!prev.profilePicUrl && profilePicUrl)
          )
            seen.set(jid, {
              jid,
              name: name || prev?.name || null,
              phone: phone || prev?.phone || null,
              profilePicUrl,
            });
        }
        data = [...seen.values()]
          .sort(
            (a, b) =>
              (a.name ? 0 : 1) - (b.name ? 0 : 1) ||
              (a.name || a.phone || "").localeCompare(
                b.name || b.phone || "",
                undefined,
                { sensitivity: "base" },
              ),
          )
          .slice(0, q ? 30 : 2000);
      }
    } else if (req.method === "GET" && url.pathname === "/messages") {
      const jid = url.searchParams.get("jid");
      if (!safeJid(jid)) throw fail(400, "Invalid conversation");
      const filter = { sid, jid: { $in: await conversationAliases(sid, jid) } };
      const before = Number(url.searchParams.get("before"));
      if (before > 0) filter.timestamp = { $lt: before };
      const queryMessages = async () =>
        (
          await messages
            .aggregate([
              { $match: filter },
              { $sort: { status: -1 } },
              {
                $group: {
                  _id: { messageId: "$messageId", fromMe: "$fromMe" },
                  message: { $first: "$$ROOT" },
                },
              },
              { $replaceRoot: { newRoot: "$message" } },
              { $match: { hiddenInCrm: { $ne: true } } },
              { $sort: { timestamp: -1, messageId: -1 } },
              { $limit: 100 },
              { $project: { _id: 0, sid: 0 } },
            ])
            .toArray()
        ).reverse();
      const rows = await queryMessages();
      if (jid.endsWith("@g.us") && rows.length) {
        const state = live.get(sid);
        const missingSenderRows = rows.filter((m) => !m.fromMe && !m.senderJid);
        if (
          missingSenderRows.length &&
          state?.socket &&
          state.status === "connected"
        ) {
          void requestGroupHistoryBackfill(
            sid,
            state.socket,
            jid,
            rows,
            missingSenderRows,
          );
        }
        const senderJids = [
          ...new Set(rows.map((m) => m.senderJid).filter(Boolean)),
        ];
        if (senderJids.length) {
          const lidSenders = senderJids.filter((id) => id.endsWith("@lid"));
          const recovered = await storedAliases(sid, lidSenders);
          if (
            lidSenders.length &&
            state?.socket?.signalRepository?.lidMapping?.getPNsForLIDs
          ) {
            const livePairs = await state.socket.signalRepository.lidMapping
              .getPNsForLIDs(lidSenders)
              .catch(() => null);
            const discovered = [];
            for (const pair of livePairs || []) {
              if (pair?.lid && pair?.pn) {
                const normLid = jidNormalizedUser(pair.lid);
                const normPn = jidNormalizedUser(pair.pn);
                recovered.set(normLid, normPn);
                discovered.push({ lid: normLid, pn: normPn });
              }
            }
            if (discovered.length)
              void directory.map(sid, discovered).catch(() => {});
          }
          const resolved = await directory.resolveSenders(
            sid,
            senderJids,
            recovered,
          );
          const missingPhone = senderJids.some(
            (id) => !resolved.get(id)?.phone,
          );
          if (missingPhone && state?.socket && state.status === "connected") {
            void refreshGroupSubjects(sid, state.socket, [jid]);
          }
          for (const msg of rows) {
            if (!msg.senderJid) continue;
            const info = resolved.get(msg.senderJid);
            if (!info) continue;
            if (!msg.senderPhone && info.phone) msg.senderPhone = info.phone;
            if (info.savedName) msg.senderName = info.savedName;
            else if (!msg.senderName && info.pushName)
              msg.senderName = info.pushName;
          }
        }
      }
      data = rows;
    } else if (req.method === "POST" && url.pathname === "/messages") {
      // Replies always use the caller's connection. Admin oversight does not grant impersonation.
      const own = scope(actor);
      const body = await readBody(req, 25 * 1024 * 1024);
      const caption = typeof body.text === "string" ? body.text.trim() : "";
      const hasMedia = body.media && typeof body.media === "object";
      const replyToMessageId = body.replyToMessageId;
      if (
        replyToMessageId !== undefined &&
        (typeof replyToMessageId !== "string" ||
          !replyToMessageId.trim() ||
          replyToMessageId.length > 160)
      ) {
        throw fail(400, "Invalid reply target");
      }
      if (
        !safeJid(body.jid) ||
        caption.length > 4096 ||
        (!caption && !hasMedia) ||
        !/^[a-f0-9-]{36}$/.test(body.requestId || "")
      ) {
        throw fail(400, "Invalid message");
      }
      let mediaBuffer = null;
      let mediaKind = "document";
      let mimeType = "application/octet-stream";
      let fileName = "attachment";
      let mediaUrl = null;
      if (hasMedia) {
        const b64 =
          typeof body.media.data === "string"
            ? body.media.data.replace(/^data:[^;]+;base64,/, "")
            : "";
        if (!b64) throw fail(400, "Attachment data is required");
        mediaBuffer = Buffer.from(b64, "base64");
        if (!mediaBuffer.length || mediaBuffer.length > 16 * 1024 * 1024) {
          throw fail(413, "Attachment size must be up to 16 MB");
        }
        mimeType =
          typeof body.media.mimeType === "string" && body.media.mimeType.trim()
            ? body.media.mimeType.trim().slice(0, 120)
            : "application/octet-stream";
        fileName =
          typeof body.media.fileName === "string" && body.media.fileName.trim()
            ? body.media.fileName.trim().slice(0, 255)
            : "attachment";
        const requestedKind = body.media.kind;
        if (requestedKind === "document") {
          mediaKind = "document";
        } else if (requestedKind === "image" || mimeType.startsWith("image/")) {
          mediaKind = "image";
        } else if (requestedKind === "video" || mimeType.startsWith("video/")) {
          mediaKind = "video";
        } else if (requestedKind === "audio" || mimeType.startsWith("audio/")) {
          mediaKind = "audio";
        } else {
          mediaKind = "document";
        }
        if (mediaBuffer.length <= 4 * 1024 * 1024) {
          mediaUrl = `data:${mimeType};base64,${b64}`;
        }
      }
      limit(`${own}:send`, 30);
      data = await serialized(own, async () => {
        const state = live.get(own);
        if (state?.status !== "connected")
          throw fail(
            409,
            "WhatsApp is disconnected. Link it again before sending.",
          );
        if (!(await checkSessionAccess(own)))
          throw fail(403, "An active company account is required");
        const aliases = await conversationAliases(own, body.jid);
        const knownConversation =
          (await chats.findOne({ sid: own, jid: { $in: aliases } })) ||
          (await contacts.findOne({ sid: own, jid: { $in: aliases } }));
        let recipientJid = body.jid;
        if (!knownConversation && !body.jid.endsWith("@g.us")) {
          const phone = /^(\d{7,15})@s\.whatsapp\.net$/.exec(body.jid)?.[1];
          if (!phone) throw fail(404, "Conversation not found");
          let matches;
          try {
            matches = await state.socket.onWhatsApp(phone);
          } catch {
            throw fail(
              502,
              "Could not verify this number on WhatsApp. Please try again.",
            );
          }
          const match = Array.isArray(matches)
            ? matches.find((item) => item?.exists && directJid(item.jid))
            : null;
          if (!match)
            throw fail(404, "This number is not registered on WhatsApp.");
          recipientJid = match.jid;
          await directory.absorb(own, [
            { id: recipientJid, phoneNumber: recipientJid },
          ]);
        }
        const id = `${own}:${body.requestId}`;
        const signatureText = hasMedia
          ? `${mediaKind}:${fileName}:${caption}`
          : caption;
        const existing = await sends.findOne({ _id: id });
        if (existing) {
          if (
            existing.jid !== body.jid ||
            existing.text !== signatureText ||
            (existing.replyToMessageId ?? null) !== (replyToMessageId ?? null)
          )
            throw fail(409, "Request ID already used");
          if (existing.messageId) return { messageId: existing.messageId };
          throw fail(
            409,
            "Previous send outcome is uncertain. Check your WhatsApp before sending again.",
          );
        }
        let quoted;
        if (replyToMessageId) {
          const target = await messages.findOne(
            { sid: own, jid: { $in: aliases }, messageId: replyToMessageId },
            {
              projection: {
                jid: 1,
                messageId: 1,
                fromMe: 1,
                senderJid: 1,
                text: 1,
                type: 1,
                mimeType: 1,
                fileName: 1,
              },
            },
          );
          if (!target)
            throw fail(
              404,
              "The message you are replying to is no longer available.",
            );
          if (
            recipientJid.endsWith("@g.us") &&
            !target.fromMe &&
            !target.senderJid
          ) {
            throw fail(
              409,
              "The original group sender is unavailable. Open the chat on WhatsApp to reply.",
            );
          }
          quoted = {
            key: {
              id: target.messageId,
              remoteJid: recipientJid,
              fromMe: target.fromMe,
              participant:
                target.senderJid ||
                (recipientJid.endsWith("@g.us") ? undefined : target.jid),
            },
            message: quotedContent(target),
          };
        }
        await sends.insertOne({
          _id: id,
          sid: own,
          jid: body.jid,
          text: signatureText,
          ...(replyToMessageId ? { replyToMessageId } : {}),
          createdAt: new Date(),
        });
        let waContent;
        if (hasMedia) {
          if (mediaKind === "image") {
            waContent = {
              image: mediaBuffer,
              mimetype: mimeType,
              ...(caption ? { caption } : {}),
            };
          } else if (mediaKind === "video") {
            waContent = {
              video: mediaBuffer,
              mimetype: mimeType,
              ...(caption ? { caption } : {}),
            };
          } else if (mediaKind === "audio") {
            waContent = { audio: mediaBuffer, mimetype: mimeType };
          } else {
            waContent = {
              document: mediaBuffer,
              mimetype: mimeType,
              fileName,
              ...(caption ? { caption } : {}),
            };
          }
        } else {
          waContent = { text: caption };
        }
        let sent;
        try {
          sent = await state.socket.sendMessage(
            recipientJid,
            waContent,
            quoted ? { quoted } : undefined,
          );
        } catch {
          throw fail(
            502,
            "Send outcome is uncertain. Check your WhatsApp before sending again.",
          );
        }
        await sends.updateOne(
          { _id: id },
          { $set: { messageId: sent.key.id } },
        );
        const extras = new Map();
        if (hasMedia) {
          extras.set(sent.key.id, {
            fileName,
            mimeType,
            fileSize: mediaBuffer.length,
            mediaUrl,
          });
        }
        if (await checkSessionAccess(own))
          await saveMessages(own, [sent], extras);
        return { messageId: sent.key.id };
      });
    } else if (req.method === "POST" && url.pathname === "/messages/actions") {
      const own = scope(actor);
      const { jid, messageId, action, emoji, destination } =
        await readBody(req);
      if (
        !safeJid(jid) ||
        typeof messageId !== "string" ||
        !messageId ||
        messageId.length > 160 ||
        !["react", "forward", "hide", "revoke"].includes(action)
      )
        throw fail(400, "Invalid message action");
      if (
        action === "react" &&
        (typeof emoji !== "string" ||
          emoji.length > 32 ||
          (emoji && !/\p{Emoji}/u.test(emoji)))
      )
        throw fail(400, "Invalid reaction");
      if (action === "forward" && !safeJid(destination))
        throw fail(400, "Invalid forward destination");
      limit(`${own}:send`, 30);
      data = await serialized(own, async () => {
        if (!(await checkSessionAccess(own)))
          throw fail(403, "An active company account is required");
        const aliases = await conversationAliases(own, jid);
        const filter = { sid: own, jid: { $in: aliases }, messageId };
        const original = await messages.findOne({
          ...filter,
          hiddenInCrm: { $ne: true },
        });
        if (!original) throw fail(404, "Message is no longer available.");
        const hideMessage = async () => {
          await messages.updateMany(filter, { $set: { hiddenInCrm: true } });
          const latest = await messages
            .find({
              sid: own,
              jid: { $in: aliases },
              hiddenInCrm: { $ne: true },
            })
            .sort({ timestamp: -1, messageId: -1 })
            .limit(1)
            .next();
          await chats.updateMany(
            { sid: own, jid: { $in: aliases }, timestamp: original.timestamp },
            {
              $set: {
                preview:
                  latest?.text?.slice(0, 160) ||
                  (latest ? `[${latest.type}]` : ""),
              },
            },
          );
          return { success: true };
        };
        if (action === "hide") return hideMessage();
        const state = live.get(own);
        if (state?.status !== "connected")
          throw fail(409, "Reconnect WhatsApp before using this action.");
        const key = {
          id: original.messageId,
          remoteJid: original.jid,
          fromMe: original.fromMe,
          ...(original.senderJid ? { participant: original.senderJid } : {}),
        };
        if (action === "revoke") {
          if (!original.fromMe)
            throw fail(
              403,
              "You can only delete your own messages for everyone.",
            );
          try {
            await state.socket.sendMessage(original.jid, { delete: key });
          } catch {
            throw fail(
              502,
              "WhatsApp could not delete this message for everyone.",
            );
          }
          return hideMessage();
        }
        if (action === "react") {
          if (
            original.jid.endsWith("@g.us") &&
            !original.fromMe &&
            !key.participant
          ) {
            throw fail(409, "The original group sender is unavailable.");
          }
          try {
            await state.socket.sendMessage(original.jid, {
              react: { key, text: emoji },
            });
          } catch {
            throw fail(502, "WhatsApp could not send this reaction.");
          }
          await messages.updateMany(filter, { $set: { myReaction: emoji } });
          return { success: true };
        }
        if (!(await chats.findOne({ sid: own, jid: destination })))
          throw fail(404, "Forward destination is no longer available.");
        let content;
        let extra;
        if (original.type === "text" && original.text) {
          content = {
            forward: { key, message: { conversation: original.text } },
            force: true,
          };
        } else {
          const encoded = /^data:[^;,]+;base64,(.+)$/.exec(
            original.mediaUrl || "",
          )?.[1];
          if (
            !encoded ||
            !["image", "video", "audio", "document"].includes(original.type)
          ) {
            throw fail(
              409,
              "This attachment is unavailable in CRM. Forward it from WhatsApp.",
            );
          }
          content = {
            [original.type]: Buffer.from(encoded, "base64"),
            mimetype: original.mimeType || "application/octet-stream",
            contextInfo: { isForwarded: true, forwardingScore: 1 },
            ...(original.type === "document"
              ? { fileName: original.fileName || "attachment" }
              : {}),
            ...(original.text && original.type !== "audio"
              ? { caption: original.text }
              : {}),
          };
          extra = {
            mediaUrl: original.mediaUrl,
            mimeType: original.mimeType,
            fileName: original.fileName,
            fileSize: original.fileSize,
          };
        }
        let sent;
        try {
          sent = await state.socket.sendMessage(destination, content);
        } catch {
          throw fail(
            502,
            "Forward outcome is uncertain. Check WhatsApp before trying again.",
          );
        }
        if (await checkSessionAccess(own)) {
          await saveMessages(
            own,
            [sent],
            extra ? new Map([[sent.key.id, extra]]) : undefined,
          );
        }
        return { messageId: sent.key.id };
      });
    } else if (req.method === "PATCH" && url.pathname === "/messages") {
      const own = scope(actor);
      const body = await readBody(req);
      const newText = typeof body.text === "string" ? body.text.trim() : "";
      const messageId =
        typeof body.messageId === "string" ? body.messageId.trim() : "";
      if (
        !safeJid(body.jid) ||
        !messageId ||
        !newText ||
        newText.length > 4096
      ) {
        throw fail(400, "Invalid message edit request");
      }
      limit(`${own}:send`, 30);
      data = await serialized(own, async () => {
        const state = live.get(own);
        if (state?.status !== "connected")
          throw fail(
            409,
            "WhatsApp is disconnected. Link it again before editing.",
          );
        if (!(await checkSessionAccess(own)))
          throw fail(403, "An active company account is required");
        const aliases = await conversationAliases(own, body.jid);
        const original = await messages.findOne({
          sid: own,
          jid: { $in: aliases },
          messageId,
          fromMe: true,
        });
        if (!original) throw fail(404, "Message not found or cannot be edited");
        try {
          await state.socket.sendMessage(original.jid, {
            text: newText,
            edit: {
              remoteJid: original.jid,
              fromMe: true,
              id: original.messageId,
            },
          });
        } catch {
          throw fail(
            502,
            "Could not edit this message on WhatsApp. Please try again.",
          );
        }
        const editedAt = Math.floor(Date.now() / 1000);
        await messages.updateMany(
          {
            sid: own,
            jid: { $in: aliases },
            messageId: original.messageId,
            fromMe: true,
          },
          { $set: { text: newText, edited: true, editedAt } },
        );
        await chats.updateMany(
          {
            sid: own,
            jid: { $in: aliases },
            timestamp: { $lte: (original.timestamp || editedAt) + 5 },
          },
          { $set: { preview: newText.slice(0, 160) } },
        );
        return {
          messageId: original.messageId,
          text: newText,
          edited: true,
          editedAt,
        };
      });
    } else throw fail(404, "Not found");
    res.end(JSON.stringify(data));
  } catch (error) {
    res.statusCode = error.status || 500;
    res.end(
      JSON.stringify({
        message: error.status
          ? error.message
          : "WhatsApp operation failed. Please try again.",
      }),
    );
  }
});
server.requestTimeout = 60000;
// Also close idle sockets. Event handlers check access before processing new data.
let checkingSessions = false;
const sessionTimer = setInterval(async () => {
  if (checkingSessions) return;
  checkingSessions = true;
  try {
    await Promise.allSettled(
      [...live.entries()].map(([sid, state]) =>
        serialized(sid, async () => {
          if (live.get(sid) === state) await checkSessionAccess(sid);
        }),
      ),
    );
  } finally {
    checkingSessions = false;
  }
}, 10000);
void getWebVersion();
server.listen(
  Number(process.env.WHATSAPP_BRIDGE_PORT || 3101),
  process.env.WHATSAPP_BRIDGE_HOST || "127.0.0.1",
);
const restoreJobs = [];
for await (const row of connections.find({
  $or: [
    { desired: true },
    {
      desired: false,
      status: "disconnected",
      error: null,
      phone: { $type: "string" },
    },
  ],
})) {
  // Restore every linked session in parallel (per-session queue still keeps each one ordered).
  restoreJobs.push(
    serialized(row._id, async () => {
      if (!row.desired) {
        if (!(await auth.findOne({ _id: `${row._id}:creds` }))) {
          await connections.updateOne(
            { _id: row._id },
            {
              $set: {
                status: "error",
                error:
                  "Saved WhatsApp session is unavailable. Disconnect and link your account again.",
              },
            },
          );
          return;
        }
        await connections.updateOne(
          { _id: row._id, desired: false, status: "disconnected" },
          { $set: { desired: true, status: "reconnecting" } },
        );
      }
      if (await connections.findOne({ _id: row._id, desired: true }))
        await connect(row._id, row.company, row.owner);
    }).catch(() => {}),
  );
}
void Promise.allSettled(restoreJobs);
async function shutdown() {
  server.close();
  clearInterval(leaseTimer);
  clearInterval(sessionTimer);
  for (const sid of live.keys()) await stop(sid);
  await leases.deleteOne({ _id: "worker", owner: leaseOwner });
  await client.close();
  process.exit(0);
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
console.info(
  "WhatsApp bridge started (private API; QR and credentials are never logged)",
);
