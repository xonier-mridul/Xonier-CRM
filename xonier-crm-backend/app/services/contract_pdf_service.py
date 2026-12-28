"""Native PDF generator for Contracts & E-Signature Audit Certificates (zero 3rd-party cost)."""
from __future__ import annotations

import base64
import html
import io
import re
from typing import Any, Dict, List, Optional

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    HRFlowable,
    Image,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

_TAG_RE = re.compile(r"<[^>]+>")


def _strip_html_to_paragraphs(raw_html: str) -> List[str]:
    if not raw_html:
        return []
    # Normalize block separators to newlines before stripping tags
    text = re.sub(r"(?i)<br\s*/?>", "\n", raw_html)
    text = re.sub(r"(?i)</(p|div|h1|h2|h3|h4|li|tr)>", "\n", text)
    text = re.sub(r"(?i)<li[^>]*>", "• ", text)
    text = _TAG_RE.sub("", text)
    text = html.unescape(text)
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    return lines


def _safe_text(value: Any) -> str:
    return html.escape(str(value or ""))


def _decode_signature_image(data_url: str) -> io.BytesIO | None:
    if not data_url or not isinstance(data_url, str):
        return None
    try:
        raw = data_url.split(",", 1)[1] if "," in data_url else data_url
        img_bytes = base64.b64decode(raw)
        if len(img_bytes) > 2 * 1024 * 1024:
            return None
        return io.BytesIO(img_bytes)
    except Exception:
        return None


def _append_certificate_story(
    story: List[Any],
    contract: Dict[str, Any],
    company_name: str,
    styles: Any,
    title_style: ParagraphStyle,
    sub_style: ParagraphStyle,
    h2_style: ParagraphStyle,
    body_style: ParagraphStyle,
    mono_style: ParagraphStyle,
    sig_typed_style: ParagraphStyle,
) -> None:
    story.append(Paragraph("Electronic Signature &amp; Audit Certificate", title_style))
    story.append(Paragraph(
        f"Contract <b>{_safe_text(contract.get('contractNumber'))}</b> · Issued by {_safe_text(company_name)}",
        sub_style,
    ))
    if contract.get("uploadedFileName"):
        story.append(Paragraph(
            f"<b>Source Document:</b> {_safe_text(contract.get('uploadedFileName'))}",
            sub_style,
        ))
    sha = contract.get("documentSha256") or "Pending finalization"
    story.append(Paragraph(f"<b>Document Integrity SHA-256:</b> {_safe_text(sha)}", mono_style))
    story.append(Spacer(1, 10))

    # Signers block
    story.append(Paragraph("Signatories", h2_style))
    signers = contract.get("signers") or []
    for s in signers:
        sig_visual: Any = Paragraph("<i>Pending signature</i>", sub_style)
        if s.get("status") == "signed":
            if s.get("signatureType") == "drawn" and s.get("signatureImage"):
                img_buf = _decode_signature_image(s["signatureImage"])
                if img_buf:
                    try:
                        sig_visual = Image(img_buf, width=48 * mm, height=16 * mm, kind="proportional")
                    except Exception:
                        sig_visual = Paragraph(_safe_text(s.get("typedName") or s.get("name")), sig_typed_style)
            else:
                sig_visual = Paragraph(_safe_text(s.get("typedName") or s.get("name")), sig_typed_style)
        elif s.get("status") == "declined":
            sig_visual = Paragraph("<b>DECLINED</b>", sub_style)

        signed_at_raw = s.get("signedAt")
        signed_at_fmt = ""
        if signed_at_raw:
            signed_at_fmt = str(signed_at_raw)[:19].replace("T", " ") + " UTC"
        info_text = (
            f"<b>{_safe_text(s.get('name'))}</b> ({_safe_text(str(s.get('role', 'signer')).title())})<br/>"
            f"Email: {_safe_text(s.get('email'))}<br/>"
            f"Status: <b>{_safe_text(str(s.get('status', 'pending')).upper())}</b>"
            + (f" · Signed: {_safe_text(signed_at_fmt)}" if signed_at_fmt else "")
            + (f"<br/>IP: {_safe_text(s.get('ipAddress'))}" if s.get("ipAddress") else "")
        )
        sig_table = Table(
            [[Paragraph(info_text, body_style), sig_visual]],
            colWidths=[110 * mm, 64 * mm],
        )
        sig_table.setStyle(TableStyle([
            ("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor("#cbd5e1")),
            ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#f8fafc")),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 8),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
            ("LEFTPADDING", (0, 0), (-1, -1), 8),
            ("RIGHTPADDING", (0, 0), (-1, -1), 8),
        ]))
        story.append(sig_table)
        story.append(Spacer(1, 6))

    # Audit Trail
    audit = contract.get("auditTrail") or []
    if audit:
        story.append(Paragraph("Audit Trail", h2_style))
        cell_style = ParagraphStyle(
            "AuditCell",
            parent=styles["Normal"],
            fontName="Helvetica",
            fontSize=7.5,
            leading=10,
            textColor=colors.HexColor("#1e293b"),
            wordWrap="CJK",
        )
        audit_rows: List[List[Any]] = [["Timestamp (UTC)", "Event", "Actor", "IP Address"]]
        for entry in audit[-30:]:
            actor_val = str(entry.get("actor") or "")
            if actor_val.startswith("gAAAAA"):
                try:
                    from app.services.commercial_relationship_service import decrypt_safe
                    dec = decrypt_safe(actor_val)
                    actor_val = dec if (dec and not dec.startswith("gAAAAA")) else "Admin"
                except Exception:
                    actor_val = "Admin"
            audit_rows.append([
                _safe_text(str(entry.get("at") or "")[:19].replace("T", " ")),
                Paragraph(_safe_text(entry.get("event") or ""), cell_style),
                Paragraph(_safe_text(actor_val), cell_style),
                _safe_text(entry.get("ip") or "—"),
            ])
        audit_table = Table(audit_rows, colWidths=[34 * mm, 62 * mm, 50 * mm, 28 * mm])
        audit_table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, -1), 8),
            ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ("LEFTPADDING", (0, 0), (-1, -1), 5),
        ]))
        story.append(audit_table)


def _merge_source_and_certificate_pdf(source_pdf_bytes: bytes, cert_pdf_bytes: bytes) -> bytes:
    from pypdf import PdfReader, PdfWriter

    writer = PdfWriter()
    src_reader = PdfReader(io.BytesIO(source_pdf_bytes))
    for page in src_reader.pages:
        writer.add_page(page)
    cert_reader = PdfReader(io.BytesIO(cert_pdf_bytes))
    for page in cert_reader.pages:
        writer.add_page(page)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def build_contract_pdf(
    contract: Dict[str, Any],
    company_name: str = "Company",
    source_pdf_bytes: Optional[bytes] = None,
) -> bytes:
    """Render a clean PDF containing either:
    - Original uploaded PDF pages + appended Electronic Signature & Audit Certificate page, OR
    - HTML-rendered contract body + Electronic Signature & Audit Certificate page.
    """
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=18 * mm,
        rightMargin=18 * mm,
        topMargin=18 * mm,
        bottomMargin=18 * mm,
        title=contract.get("title") or "Contract",
    )
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "ContractTitle",
        parent=styles["Heading1"],
        fontSize=17,
        leading=21,
        textColor=colors.HexColor("#0f172a"),
        spaceAfter=4,
    )
    sub_style = ParagraphStyle(
        "ContractSub",
        parent=styles["Normal"],
        fontSize=9,
        leading=13,
        textColor=colors.HexColor("#475569"),
        spaceAfter=10,
    )
    h2_style = ParagraphStyle(
        "SectionHeading",
        parent=styles["Heading2"],
        fontSize=12,
        leading=16,
        textColor=colors.HexColor("#0f766e"),
        spaceBefore=12,
        spaceAfter=6,
    )
    body_style = ParagraphStyle(
        "ContractBody",
        parent=styles["Normal"],
        fontSize=9.5,
        leading=14,
        textColor=colors.HexColor("#1e293b"),
        spaceAfter=6,
    )
    mono_style = ParagraphStyle(
        "Mono",
        parent=styles["Normal"],
        fontName="Courier",
        fontSize=8,
        leading=11,
        textColor=colors.HexColor("#334155"),
    )
    sig_typed_style = ParagraphStyle(
        "TypedSig",
        parent=styles["Normal"],
        fontName="Times-Italic",
        fontSize=18,
        leading=22,
        textColor=colors.HexColor("#0f172a"),
    )

    if source_pdf_bytes:
        cert_story: List[Any] = []
        _append_certificate_story(
            cert_story,
            contract,
            company_name,
            styles,
            title_style,
            sub_style,
            h2_style,
            body_style,
            mono_style,
            sig_typed_style,
        )
        doc.build(cert_story)
        cert_bytes = buf.getvalue()
        try:
            return _merge_source_and_certificate_pdf(source_pdf_bytes, cert_bytes)
        except Exception:
            return cert_bytes

    story: List[Any] = []

    # Header
    story.append(Paragraph(_safe_text(contract.get("title") or "Agreement"), title_style))
    meta_line = (
        f"<b>{_safe_text(contract.get('contractNumber'))}</b> &nbsp;·&nbsp; "
        f"{_safe_text(company_name)} &nbsp;·&nbsp; "
        f"Status: <b>{_safe_text(str(contract.get('status', 'draft')).upper().replace('_', ' '))}</b>"
    )
    story.append(Paragraph(meta_line, sub_style))

    # Key Commercial Summary Table
    currency = contract.get("currency") or "USD"
    val = contract.get("contractValue")
    val_str = f"{currency} {float(val):,.2f}" if val is not None else "—"
    meta_rows = [
        ["Counterparty", _safe_text(contract.get("counterpartyName") or "—"), "Contract Value", _safe_text(val_str)],
        ["Category", _safe_text(str(contract.get("category") or "client_msa").replace("_", " ").title()),
         "Effective Term", f"{_safe_text(contract.get('startDate') or '—')} to {_safe_text(contract.get('endDate') or '—')}"],
    ]
    meta_table = Table(meta_rows, colWidths=[30 * mm, 60 * mm, 30 * mm, 54 * mm])
    meta_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#f1f5f9")),
        ("BACKGROUND", (2, 0), (2, -1), colors.HexColor("#f1f5f9")),
        ("TEXTCOLOR", (0, 0), (-1, -1), colors.HexColor("#1e293b")),
        ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
        ("FONTNAME", (2, 0), (2, -1), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 8.5),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
    ]))
    story.append(meta_table)
    story.append(Spacer(1, 8))
    story.append(HRFlowable(width="100%", thickness=0.7, color=colors.HexColor("#cbd5e1")))
    story.append(Spacer(1, 8))

    # Contract Body
    body_html = contract.get("renderedHtml") or contract.get("bodyHtml") or ""
    for line in _strip_html_to_paragraphs(body_html):
        story.append(Paragraph(_safe_text(line), body_style))

    # Page 2: Electronic Signature & Audit Certificate
    story.append(PageBreak())
    _append_certificate_story(
        story,
        contract,
        company_name,
        styles,
        title_style,
        sub_style,
        h2_style,
        body_style,
        mono_style,
        sig_typed_style,
    )

    doc.build(story)
    return buf.getvalue()
