"""Idempotent, resumable backfill of `normalizedPhoneHash` for pre-existing leads.

Safe to run any number of times and while the app is live:
  * only touches leads that do not have the field yet
  * works in small batches, one bulk write per batch
  * never modifies any other field

Run:  python -m app.scripts.backfill_normalized_phone
"""
import asyncio
import logging

from pymongo import UpdateOne

from app.core.crypto import encryptor
from app.db import db as database
from app.utils.phone_normalizer import hash_normalized_phone

logger = logging.getLogger(__name__)
BATCH_SIZE = 500


def _decrypt(value):
    # Older records may be wrapped in several encryption layers.
    while isinstance(value, str) and value.startswith("gAAAAA"):
        try:
            value = encryptor.decrypt_data(value)
        except Exception:
            return None
    return value


async def backfill() -> int:
    await database.connect_db()
    leads = database.db["leads"]
    updated = 0
    query = {"phone": {"$type": "string", "$ne": ""}, "normalizedPhoneHash": {"$exists": False}}

    while True:
        batch = await leads.find(query, {"phone": 1, "country": 1}).limit(BATCH_SIZE).to_list(length=BATCH_SIZE)
        if not batch:
            break
        ops = []
        for doc in batch:
            phone = _decrypt(doc.get("phone"))
            value = hash_normalized_phone(phone, default_region=doc.get("country")) if phone else None
            # Store None when it cannot be computed so the lead is not retried forever.
            ops.append(UpdateOne({"_id": doc["_id"]}, {"$set": {"normalizedPhoneHash": value}}))
        await leads.bulk_write(ops, ordered=False)
        updated += len(ops)
        logger.info("Backfilled %s leads", updated)

    print(f"Backfill complete: {updated} leads updated")
    return updated


if __name__ == "__main__":
    asyncio.run(backfill())
