// WhatsApp LIDs are opaque identifiers. They must never be displayed as phone numbers.
export function phoneFromJid(jid) {
  if (typeof jid !== "string") return null;
  const pnMatch = /^(\d{7,15})(?::\d+)?@s\.whatsapp\.net$/.exec(jid);
  if (pnMatch) return `+${pnMatch[1]}`;
  const plusMatch = /^\+(\d{7,15})$/.exec(jid);
  return plusMatch ? `+${plusMatch[1]}` : null;
}
export function pnJidFromValue(value) {
  const phone = phoneFromJid(value);
  return phone ? `${phone.slice(1)}@s.whatsapp.net` : null;
}
export function displayContact(chat, contact = {}) {
  const phone = phoneFromJid(contact.phoneNumber) || phoneFromJid(chat.jid);
  const legacyId = chat.jid.split("@")[0];
  const savedName = typeof contact.name === "string" ? contact.name.trim() : "";
  const group = chat.jid.endsWith("@g.us");
  const rawName =
    typeof chat.name === "string" && chat.name.trim() && chat.name !== legacyId
      ? chat.name.trim()
      : "";
  const rawSubject =
    typeof chat.subject === "string" &&
    chat.subject.trim() &&
    chat.subject !== legacyId
      ? chat.subject.trim()
      : "";
  const groupName = rawName || rawSubject;
  return {
    ...chat,
    phone,
    profilePicUrl: contact.profilePicUrl || chat.profilePicUrl || null,
    name: group
      ? groupName || "WhatsApp group"
      : savedName || phone || "Contact syncing…",
  };
}

export class ContactDirectory {
  constructor(collection) {
    this.collection = collection;
  }
  async absorb(sid, batch) {
    const valid = (batch || []).filter(
      (c) =>
        c &&
        [c.id, c.lid, c.phoneNumber].some(
          (v) => typeof v === "string" && /@(lid|s\.whatsapp\.net)$/.test(v),
        ),
    );
    for (let offset = 0; offset < valid.length; offset += 200) {
      const chunk = valid.slice(offset, offset + 200);
      const allJids = [
        ...new Set(
          chunk.flatMap((c) =>
            [c.id, c.lid, c.phoneNumber].filter(
              (v) =>
                typeof v === "string" && /@(lid|s\.whatsapp\.net)$/.test(v),
            ),
          ),
        ),
      ];
      if (!allJids.length) continue;
      const existing = await this.collection
        .find({ sid, jid: { $in: allJids } })
        .toArray();
      const phones = [
        ...new Set([
          ...allJids.filter(phoneFromJid),
          ...existing.map((r) => r.phoneNumber).filter(Boolean),
        ]),
      ];
      const linked = phones.length
        ? await this.collection
            .find({ sid, phoneNumber: { $in: phones } })
            .toArray()
        : [];
      const byJid = new Map([...existing, ...linked].map((r) => [r.jid, r]));
      const byPhone = new Map();
      for (const r of [...existing, ...linked]) {
        if (r.phoneNumber) {
          if (!byPhone.has(r.phoneNumber)) byPhone.set(r.phoneNumber, []);
          byPhone.get(r.phoneNumber).push(r);
        }
      }
      const ops = new Map();
      for (const contact of chunk) {
        let aliases = [
          ...new Set(
            [contact.id, contact.lid, contact.phoneNumber].filter(
              (v) =>
                typeof v === "string" && /@(lid|s\.whatsapp\.net)$/.test(v),
            ),
          ),
        ];
        const previous = aliases.map((j) => byJid.get(j)).filter(Boolean);
        const phoneNumber =
          aliases.find(phoneFromJid) ||
          previous.find((r) => r.phoneNumber)?.phoneNumber;
        if (phoneNumber && byPhone.has(phoneNumber)) {
          const phoneRows = byPhone.get(phoneNumber);
          aliases = [...new Set([...aliases, ...phoneRows.map((r) => r.jid)])];
          previous.push(...phoneRows);
        }
        const name =
          typeof contact.name === "string" && contact.name.trim()
            ? contact.name.trim()
            : previous.find((r) => r.name)?.name;
        const rawNotify = [contact.notify, contact.verifiedName].find(
          (v) => typeof v === "string" && v.trim(),
        );
        const notify = rawNotify
          ? rawNotify.trim()
          : previous.find((r) => r.notify)?.notify;
        const profilePicUrl =
          typeof contact.profilePicUrl === "string" &&
          /^https:\/\//i.test(contact.profilePicUrl)
            ? contact.profilePicUrl
            : typeof contact.imgUrl === "string" &&
                /^https:\/\//i.test(contact.imgUrl)
              ? contact.imgUrl
              : undefined;
        for (const jid of aliases) {
          const prev = ops.get(jid) || {};
          ops.set(jid, {
            ...(prev.phoneNumber || phoneNumber
              ? { phoneNumber: phoneNumber || prev.phoneNumber }
              : {}),
            ...(name !== undefined || prev.name !== undefined
              ? { name: name ?? prev.name }
              : {}),
            ...(notify !== undefined || prev.notify !== undefined
              ? { notify: notify ?? prev.notify }
              : {}),
            ...(profilePicUrl || prev.profilePicUrl
              ? { profilePicUrl: profilePicUrl || prev.profilePicUrl }
              : {}),
            ...(typeof contact.status === "string"
              ? { about: contact.status }
              : {}),
            ...(contact.groupOnly === false ? { groupOnly: false } : {}),
          });
        }
      }
      if (ops.size) {
        await this.collection.bulkWrite(
          [...ops.entries()].map(([jid, setFields]) => ({
            updateOne: {
              filter: { sid, jid },
              update: {
                ...(Object.keys(setFields).length ? { $set: setFields } : {}),
                $setOnInsert: {
                  sid,
                  jid,
                  ...(valid.some(
                    (c) =>
                      c.groupOnly && [c.id, c.lid, c.phoneNumber].includes(jid),
                  )
                    ? { groupOnly: true }
                    : {}),
                },
              },
              upsert: true,
            },
          })),
        );
      }
    }
  }
  async map(sid, mappings) {
    const batch = (mappings || [])
      .filter((item) => item?.lid?.endsWith("@lid") && phoneFromJid(item.pn))
      .map((item) => ({ id: item.lid, phoneNumber: item.pn }));
    if (batch.length) await this.absorb(sid, batch);
  }
  async conversationAliases(sid, jid) {
    if (jid.endsWith("@g.us")) return [jid];
    const contact = await this.collection.find({ sid, jid }).toArray();
    const phoneNumber =
      contact[0]?.phoneNumber || (phoneFromJid(jid) ? jid : null);
    if (!phoneNumber) return [jid];
    const aliases = await this.collection.find({ sid, phoneNumber }).toArray();
    return [...new Set([jid, phoneNumber, ...aliases.map((row) => row.jid)])];
  }

  async decorate(sid, batch, recoveredPhones = new Map()) {
    const rows = await this.collection
      .find({ sid, jid: { $in: batch.map((chat) => chat.jid) } })
      .toArray();
    const byJid = new Map(rows.map((row) => [row.jid, row]));
    const phoneNumbers = [
      ...new Set([
        ...rows.map((row) => row.phoneNumber).filter(Boolean),
        ...recoveredPhones.values(),
      ]),
    ];
    const aliases = phoneNumbers.length
      ? await this.collection
          .find({
            sid,
            $or: [
              { phoneNumber: { $in: phoneNumbers } },
              { jid: { $in: phoneNumbers } },
            ],
          })
          .toArray()
      : [];
    const names = new Map();
    for (const alias of aliases) {
      const phone = alias.phoneNumber || alias.jid;
      if (
        !names.has(phone) &&
        typeof alias.name === "string" &&
        alias.name.trim()
      )
        names.set(phone, alias.name);
    }
    return batch.map((chat) => {
      const phone =
        phoneFromJid(recoveredPhones.get(chat.jid)) || phoneFromJid(chat.jid);
      const phoneContact = phone
        ? aliases.find((alias) => alias.phoneNumber === phone)
        : null;
      const contact = byJid.get(chat.jid) || phoneContact || {};
      const phoneNumber = contact.phoneNumber || recoveredPhones.get(chat.jid);
      return displayContact(chat, {
        ...contact,
        phoneNumber,
        name: contact.name || names.get(phoneNumber),
      });
    });
  }

  async resolveSenders(sid, jids, recoveredPhones = new Map()) {
    const unique = [...new Set((jids || []).filter(Boolean))];
    if (!unique.length) return new Map();
    const rows = await this.collection
      .find({ sid, jid: { $in: unique } })
      .toArray();
    const byJid = new Map(rows.map((row) => [row.jid, row]));
    const rawPhones = [
      ...rows.map((row) => row.phoneNumber).filter(Boolean),
      ...unique.filter(phoneFromJid),
      ...recoveredPhones.values(),
    ];
    const phoneVariants = [
      ...new Set(
        rawPhones.flatMap((v) => {
          const p = phoneFromJid(v);
          return p ? [v, p, `${p.slice(1)}@s.whatsapp.net`] : [v];
        }),
      ),
    ];
    const aliases = phoneVariants.length
      ? await this.collection
          .find({
            sid,
            $or: [
              { phoneNumber: { $in: phoneVariants } },
              { jid: { $in: phoneVariants } },
            ],
          })
          .toArray()
      : [];
    const namesByPhone = new Map();
    const notifyByPhone = new Map();
    for (const alias of aliases) {
      const canonicalPhone =
        phoneFromJid(alias.phoneNumber) || phoneFromJid(alias.jid);
      if (!canonicalPhone) continue;
      if (
        !namesByPhone.has(canonicalPhone) &&
        typeof alias.name === "string" &&
        alias.name.trim()
      ) {
        namesByPhone.set(canonicalPhone, alias.name.trim());
      }
      if (
        !notifyByPhone.has(canonicalPhone) &&
        typeof alias.notify === "string" &&
        alias.notify.trim()
      ) {
        notifyByPhone.set(canonicalPhone, alias.notify.trim());
      }
    }
    const result = new Map();
    for (const jid of unique) {
      const row = byJid.get(jid) || {};
      const pnCandidate =
        row.phoneNumber ||
        recoveredPhones.get(jid) ||
        (phoneFromJid(jid) ? jid : null);
      const phone = phoneFromJid(pnCandidate) || phoneFromJid(jid) || null;
      const savedName =
        (typeof row.name === "string" && row.name.trim()
          ? row.name.trim()
          : null) || (phone ? namesByPhone.get(phone) || null : null);
      const pushName =
        (typeof row.notify === "string" && row.notify.trim()
          ? row.notify.trim()
          : null) || (phone ? notifyByPhone.get(phone) || null : null);
      result.set(jid, { phone, savedName, pushName });
    }
    return result;
  }
}

export function mergeChatAliases(chats) {
  const conversations = new Map();
  for (const chat of chats) {
    // Only a verified phone mapping joins conversations. Equal names are insufficient.
    const jid =
      !chat.jid.endsWith("@g.us") && chat.phone
        ? `${chat.phone.slice(1)}@s.whatsapp.net`
        : chat.jid;
    const previous = conversations.get(jid);
    if (!previous || chat.timestamp > previous.timestamp) {
      conversations.set(jid, { ...chat, jid });
    }
  }
  return [...conversations.values()].sort((a, b) => b.timestamp - a.timestamp);
}
