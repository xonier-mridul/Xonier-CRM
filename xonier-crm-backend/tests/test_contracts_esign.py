import unittest
from types import SimpleNamespace

from bson import ObjectId

from app.services.contract_pdf_service import build_contract_pdf
from app.services.contract_service import ContractService
from app.utils.custom_exception import AppException


class _Cursor:
    def __init__(self, docs):
        self._docs = list(docs)

    def sort(self, *_):
        return self

    async def __aiter__(self):
        for d in self._docs:
            yield d


class _Collection:
    def __init__(self, docs=None):
        self.docs = list(docs or [])

    def _matches(self, doc, filt):
        for k, v in filt.items():
            if k == "$or":
                if not any(self._matches(doc, clause) for clause in v):
                    return False
            elif k == "signers.tokenHash":
                if not any(s.get("tokenHash") == v for s in (doc.get("signers") or [])):
                    return False
            elif k == "signers.tokenHashes":
                if not any(v in (s.get("tokenHashes") or []) for s in (doc.get("signers") or [])):
                    return False
            elif doc.get(k) != v:
                return False
        return True

    def find(self, filt):
        return _Cursor([d for d in self.docs if self._matches(d, filt)])

    async def find_one(self, filt, projection=None):
        for d in self.docs:
            if self._matches(d, filt):
                return d
        return None

    async def count_documents(self, filt):
        return sum(1 for d in self.docs if self._matches(d, filt))

    async def insert_one(self, doc):
        if "_id" not in doc:
            doc["_id"] = ObjectId()
        self.docs.append(doc)
        return SimpleNamespace(inserted_id=doc["_id"])

    async def insert_many(self, docs):
        for d in docs:
            if "_id" not in d:
                d["_id"] = ObjectId()
            self.docs.append(d)
        return SimpleNamespace(inserted_ids=[d["_id"] for d in docs])

    async def update_one(self, filt, update):
        for d in self.docs:
            if self._matches(d, filt):
                if "$set" in update:
                    for k, v in update["$set"].items():
                        parts = k.split(".")
                        if len(parts) == 3:
                            d[parts[0]][int(parts[1])][parts[2]] = v
                        elif len(parts) == 2:
                            d[parts[0]][int(parts[1])] = v
                        else:
                            d[k] = v
                if "$push" in update:
                    for k, v in update["$push"].items():
                        parts = k.split(".")
                        if len(parts) == 3:
                            lst = d[parts[0]][int(parts[1])].setdefault(parts[2], [])
                        else:
                            lst = d.setdefault(k, [])
                        if isinstance(v, dict) and "$each" in v:
                            lst.extend(v["$each"])
                        else:
                            lst.append(v)
                return SimpleNamespace(matched_count=1)
        return SimpleNamespace(matched_count=0)


class _FakeDB:
    def __init__(self, cols):
        self._cols = cols

    def __getitem__(self, name):
        if name not in self._cols:
            self._cols[name] = _Collection()
        return self._cols[name]


class ContractESignTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.company_id = ObjectId()
        self.db = _FakeDB({
            "companies": _Collection([{"_id": self.company_id, "companyName": "Conceito 4.0"}]),
        })
        self.service = ContractService(db=self.db)
        self.actor = {"_id": str(ObjectId()), "email": "admin@conceito.com"}

    async def test_full_native_esign_lifecycle_and_pdf_generation(self):
        templates = await self.service.list_templates(self.company_id)
        self.assertGreaterEqual(len(templates), 4)
        msa = next(t for t in templates if t["category"] == "client_msa")

        created = await self.service.create_contract(
            self.company_id,
            "Conceito 4.0",
            {
                "title": "Annual SaaS Subscription MSA",
                "category": "client_msa",
                "templateId": msa["id"],
                "counterpartyName": "Lucas Silva",
                "counterpartyCompany": "Acme Brasil",
                "counterpartyEmail": "lucas@acme.com.br",
                "currency": "BRL",
                "contractValue": 120000,
            },
            self.actor,
            ip="127.0.0.1",
        )
        self.assertEqual(created["status"], "draft")
        self.assertIn("Acme Brasil", created["renderedHtml"])

        sent = await self.service.send_contract(
            self.company_id, "Conceito 4.0", created["id"], self.actor, "http://localhost:3000", ip="127.0.0.1"
        )
        self.assertEqual(sent["contract"]["status"], "sent")
        self.assertEqual(len(sent["signingLinks"]), 1)
        raw_token = sent["signingLinks"][0]["signUrl"].split("/sign/")[1]

        # Public view marks signer as viewed
        session = await self.service.get_public_signing_session(raw_token, ip="203.0.113.5")
        self.assertEqual(session["signer"]["status"], "viewed")

        # Must require consent
        with self.assertRaises(AppException):
            await self.service.submit_public_signature(raw_token, "typed", None, "Lucas Silva", False)

        # Sign electronically
        signed = await self.service.submit_public_signature(
            raw_token, "typed", None, "Lucas Silva", True, ip="203.0.113.5", ua="Chrome"
        )
        self.assertTrue(signed["signed"])
        self.assertEqual(signed["contractStatus"], "signed")
        self.assertTrue(len(signed["documentSha256"]) == 64)

        # Double-signing rejected
        with self.assertRaises(AppException):
            await self.service.submit_public_signature(raw_token, "typed", None, "Lucas Silva", True)

        # Native ReportLab PDF renders cleanly
        pdf_bytes, filename = await self.service.get_pdf_bytes(self.company_id, "Conceito 4.0", created["id"])
        self.assertTrue(filename.endswith(".pdf"))
        self.assertTrue(pdf_bytes.startswith(b"%PDF-"))
        self.assertGreater(len(pdf_bytes), 1500)

    async def test_uploaded_pdf_contract_merges_with_audit_certificate(self):
        import io
        from pypdf import PdfReader

        # Use a valid 2-page PDF generated by build_contract_pdf as our sample uploaded PDF
        sample_pdf = build_contract_pdf({"title": "Uploaded NDA", "contractNumber": "SAMPLE", "renderedHtml": "<p>NDA Terms</p>"})
        orig_pages = len(PdfReader(io.BytesIO(sample_pdf)).pages)

        uploaded = await self.service.create_uploaded_pdf_contract(
            self.company_id,
            "Conceito 4.0",
            {
                "title": "Client Uploaded NDA",
                "category": "nda",
                "counterpartyName": "Ana Costa",
                "counterpartyEmail": "ana@client.com",
            },
            pdf_bytes=sample_pdf,
            filename="client_nda.pdf",
            actor={"_id": str(ObjectId()), "email": "admin@conceito40.com"},
        )
        self.assertTrue(uploaded["hasUploadedPdf"])
        self.assertEqual(uploaded["uploadedFileName"], "client_nda.pdf")

        sent = await self.service.send_contract(
            self.company_id, "Conceito 4.0", uploaded["id"], {"email": "admin@conceito40.com"}, "https://crm.example.com"
        )
        token = sent["signingLinks"][0]["signUrl"].split("/sign/")[1]

        # Public source PDF preview returns exact uploaded bytes
        raw_preview, preview_name = await self.service.get_public_source_pdf_bytes(token)
        self.assertEqual(raw_preview, sample_pdf)
        self.assertEqual(preview_name, "client_nda.pdf")

        # Sign and verify merged PDF has original pages + 1 certificate page
        await self.service.submit_public_signature(token, "typed", None, "Ana Costa", True, ip="198.51.100.7")
        merged_pdf, _ = await self.service.get_public_pdf_bytes(token)
        merged_pages = len(PdfReader(io.BytesIO(merged_pdf)).pages)
        self.assertEqual(merged_pages, orig_pages + 1)


if __name__ == "__main__":
    unittest.main()
