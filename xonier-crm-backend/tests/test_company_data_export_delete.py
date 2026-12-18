import csv
import io
import json
import sys
import types
import unittest
import zipfile
from types import SimpleNamespace


# Allow running unit tests with stdlib python3 even if project venv isn't activated.
def _install_stubs_if_needed():
    try:
        import bson  # noqa: F401
    except ImportError:
        bson_mod = types.ModuleType("bson")

        class FakeObjectId(str):
            def __new__(cls, val="507f1f77bcf86cd799439011"):
                return super().__new__(cls, str(val))

            @classmethod
            def is_valid(cls, val):
                s = str(val)
                return len(s) == 24 and all(c in "0123456789abcdefABCDEF" for c in s)

        class FakeDBRef:
            def __init__(self, collection, id):
                self.collection = collection
                self.id = id

        bson_mod.ObjectId = FakeObjectId
        bson_mod.DBRef = FakeDBRef
        sys.modules["bson"] = bson_mod

    if "app.core.config" not in sys.modules:
        try:
            import pydantic_settings  # noqa: F401
        except ImportError:
            cfg_mod = types.ModuleType("app.core.config")
            cfg_mod.get_setting = lambda: SimpleNamespace(DATABASE_NAME="test_crm")
            sys.modules["app.core.config"] = cfg_mod

    if "app.db.db" not in sys.modules:
        try:
            import motor  # noqa: F401
        except ImportError:
            db_mod = types.ModuleType("app.db.db")
            db_mod.Client = None
            sys.modules["app.db.db"] = db_mod

    if "app.utils.custom_exception" not in sys.modules:
        try:
            import fastapi  # noqa: F401
        except ImportError:
            exc_mod = types.ModuleType("app.utils.custom_exception")

            class AppException(Exception):
                def __init__(self, status_code: int, message: str):
                    self.status_code = status_code
                    self.message = message
                    super().__init__(message)

            exc_mod.AppException = AppException
            sys.modules["app.utils.custom_exception"] = exc_mod


_install_stubs_if_needed()

from bson import ObjectId  # noqa: E402
from app.services.company_data_service import (  # noqa: E402
    AUDIT_COLLECTION,
    CONFIRM_DELETE_PHRASE,
    CompanyDataService,
)
from app.utils.custom_exception import AppException  # noqa: E402


class _FakeCursor:
    def __init__(self, docs):
        self._docs = list(docs)
        self._idx = 0

    def __aiter__(self):
        return self

    async def __anext__(self):
        if self._idx >= len(self._docs):
            raise StopAsyncIteration
        item = self._docs[self._idx]
        self._idx += 1
        return item


class _FakeCollection:
    def __init__(self, docs=None):
        self.docs = list(docs or [])

    def _matches(self, doc, filt):
        if "$or" in filt:
            return any(self._matches(doc, clause) for clause in filt["$or"])
        for key, expected in filt.items():
            if key == "companyId.$id":
                val = doc.get("companyId")
                if getattr(val, "id", None) != expected:
                    return False
            elif doc.get(key) != expected:
                return False
        return True

    def find(self, filt):
        return _FakeCursor([d for d in self.docs if self._matches(d, filt)])

    async def find_one(self, filt):
        for d in self.docs:
            if self._matches(d, filt):
                return d
        return None

    async def count_documents(self, filt):
        return sum(1 for d in self.docs if self._matches(d, filt))

    async def delete_many(self, filt):
        before = len(self.docs)
        self.docs = [d for d in self.docs if not self._matches(d, filt)]
        return SimpleNamespace(deleted_count=before - len(self.docs))

    async def delete_one(self, filt):
        for i, d in enumerate(self.docs):
            if self._matches(d, filt):
                self.docs.pop(i)
                return SimpleNamespace(deleted_count=1)
        return SimpleNamespace(deleted_count=0)

    async def insert_one(self, doc):
        self.docs.append(doc)
        return SimpleNamespace(inserted_id="audit1")


class _FakeDB:
    def __init__(self, collections):
        self._cols = collections

    async def list_collection_names(self):
        return list(self._cols.keys())

    def __getitem__(self, name):
        if name not in self._cols:
            self._cols[name] = _FakeCollection()
        return self._cols[name]


class TestCompanyDataService(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.c1 = ObjectId("507f1f77bcf86cd799439011")
        self.c2 = ObjectId("507f1f77bcf86cd799439022")
        self.company = SimpleNamespace(
            id=self.c1,
            companyId="COMP-001",
            companyName="Conceito 4.0",
        )
        self.actor = {"id": "user-1", "email": "admin@conceito.com"}

        self.db = _FakeDB({
            "companies": _FakeCollection([
                {"_id": self.c1, "companyName": "Conceito 4.0", "companyId": "COMP-001"},
                {"_id": self.c2, "companyName": "Other Corp", "companyId": "COMP-002"},
            ]),
            "leads": _FakeCollection([
                {"_id": "l1", "companyId": self.c1, "fullName": "Alice", "email": "a@test.com"},
                {"_id": "l2", "companyId": self.c2, "fullName": "Bob", "email": "b@test.com"},
            ]),
            "users": _FakeCollection([
                {"_id": "u1", "companyId": self.c1, "email": "admin@conceito.com", "password": "hashed-secret"},
            ]),
            "whatsapp_auth": _FakeCollection([
                {"_id": "wa1", "companyId": self.c1, "sessionKey": "super-secret-key"},
            ]),
            "whatsapp_chats": _FakeCollection([
                {"_id": "wc1", "companyId": self.c1, "title": "Chat 1"},
            ]),
        })
        self.service = CompanyDataService(db=self.db)

    async def test_export_json_zip_isolates_tenant_and_redacts_secrets(self):
        zip_buf, filename, manifest = await self.service.export_company_data(
            company=self.company, actor=self.actor, export_format="json"
        )
        self.assertTrue(filename.endswith(".zip"))
        self.assertEqual(manifest["totalRecords"], 4)  # companies(1) + leads(1) + users(1) + whatsapp_chats(1)

        with zipfile.ZipFile(zip_buf, "r") as zf:
            names = set(zf.namelist())
            self.assertIn("manifest.json", names)
            self.assertIn("leads.json", names)
            self.assertIn("users.json", names)
            self.assertIn("whatsapp_chats.json", names)
            self.assertNotIn("whatsapp_auth.json", names)

            leads = json.loads(zf.read("leads.json"))
            self.assertEqual(len(leads), 1)
            self.assertEqual(leads[0]["fullName"], "Alice")

            users = json.loads(zf.read("users.json"))
            self.assertEqual(users[0]["password"], "[REDACTED]")

        self.assertEqual(len(self.db[AUDIT_COLLECTION].docs), 1)
        self.assertEqual(self.db[AUDIT_COLLECTION].docs[0]["action"], "export")

    async def test_export_csv_format(self):
        zip_buf, _, _ = await self.service.export_company_data(
            company=self.company, actor=self.actor, export_format="csv"
        )
        with zipfile.ZipFile(zip_buf, "r") as zf:
            self.assertIn("leads.csv", zf.namelist())
            rows = list(csv.DictReader(io.StringIO(zf.read("leads.csv").decode("utf-8"))))
            self.assertEqual(len(rows), 1)
            self.assertEqual(rows[0]["fullName"], "Alice")

    async def test_delete_requires_exact_confirmation(self):
        with self.assertRaises(AppException) as ctx:
            await self.service.delete_company_data(
                company=self.company,
                actor=self.actor,
                confirm=True,
                confirm_phrase="WRONG",
            )
        self.assertEqual(ctx.exception.status_code, 400)

    async def test_delete_dry_run_does_not_remove_records(self):
        res = await self.service.delete_company_data(
            company=self.company,
            actor=self.actor,
            confirm=True,
            confirm_phrase=CONFIRM_DELETE_PHRASE,
            dry_run=True,
        )
        self.assertTrue(res["dryRun"])
        self.assertEqual(res["totalDeleted"], 5)  # includes whatsapp_auth
        self.assertEqual(len(self.db["leads"].docs), 2)
        self.assertEqual(len(self.db["whatsapp_auth"].docs), 1)

    async def test_delete_wipes_only_target_tenant_including_auth(self):
        res = await self.service.delete_company_data(
            company=self.company,
            actor=self.actor,
            confirm=True,
            confirm_phrase=CONFIRM_DELETE_PHRASE,
            dry_run=False,
        )
        self.assertFalse(res["dryRun"])
        self.assertEqual(res["totalDeleted"], 5)
        # Other tenant's records remain untouched
        self.assertEqual([d["_id"] for d in self.db["leads"].docs], ["l2"])
        self.assertEqual([d["_id"] for d in self.db["companies"].docs], [self.c2])
        # Auth secrets wiped
        self.assertEqual(len(self.db["whatsapp_auth"].docs), 0)
        # Audit log recorded
        self.assertEqual(len(self.db[AUDIT_COLLECTION].docs), 1)
        self.assertEqual(self.db[AUDIT_COLLECTION].docs[0]["action"], "delete")


if __name__ == "__main__":
    unittest.main()
