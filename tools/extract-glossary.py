"""Extract the 80-term glossary from the source .docx into content/*.json.

Usage (one-off, or when the source document changes):
    python -I tools/extract-glossary.py "<path to digital glossary.docx>"

Writes:
    content/source/digital-glossary.txt   the document's paragraphs, verbatim (provenance + test fixture)
    content/terms.json                    id, code, term, ipa, en, topic
    content/translations/vi.json          Vietnamese meanings, status "source"
    content/topics.json, content/pairs.json

Term, IPA, EN and VN text are copied verbatim. Topics and confusable pairs are curated here.
Never hand-edit the verbatim fields in the JSON: change the source and re-run this script.
"""
import json
import re
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"

TOPICS = [
    {"id": "customs", "name": {"en": "Customs & Trade", "vi": "Hải quan & Thương mại"}},
    {"id": "ports", "name": {"en": "Ports & Shipping", "vi": "Cảng & Vận tải biển"}},
    {"id": "warehouse", "name": {"en": "Warehousing", "vi": "Kho bãi"}},
    {"id": "road", "name": {"en": "Road & Intermodal", "vi": "Vận tải bộ & Đa phương thức"}},
    {"id": "cargo", "name": {"en": "Cargo & Packaging", "vi": "Hàng hóa & Đóng gói"}},
    {"id": "docs", "name": {"en": "Documents & Charges", "vi": "Chứng từ & Chi phí"}},
]

TOPIC_OF = {
    "customs": "Advalorem Arbitrage Bonded Brokerage Clearance Contraband Drawback Dumping Duty "
    "Embargo Entrepot Excise Exemption Harmonization Inward Outward Quota Sanction Tariff",
    "ports": "Berth Bulkhead Bunkering Charter Draft Feeder Flotsam Jetsam Lighterage Mooring Pilotage "
    "Quay Stevedore Stowage Transshipment Wharfage",
    "warehouse": "Aisle Backorder Bin Cantilever Dock Mezzanine Picking Putaway Racking Replenishment "
    "Shrinkage Slotting Staging",
    "road": "Backhaul Bobtail Cabotage Chassis Deadhead Dispatcher Drayage Haulage Intermodal Linehaul Reefer "
    "Telematics Tractor Transit",
    "cargo": "Crate Dunnage Freight Gaylord Pallet Palletization Payload Tare",
    "docs": "Carrier Consignee Consignment Consignor Demurrage Detention Diversion Indemnity Manifest "
    "Transit Waybill",
}

PAIRS = [
    ("Demurrage", "Detention"), ("Consignor", "Consignee"), ("Flotsam", "Jetsam"),
    ("Inward", "Outward"), ("Tare", "Payload"), ("Backhaul", "Deadhead"), ("Bobtail", "Deadhead"),
    ("Berth", "Quay"), ("Waybill", "Manifest"), ("Duty", "Tariff"), ("Excise", "Duty"),
    ("Embargo", "Sanction"), ("Drayage", "Haulage"), ("Linehaul", "Haulage"),
    ("Pallet", "Palletization"), ("Putaway", "Picking"), ("Putaway", "Replenishment"),
    ("Lighterage", "Transshipment"), ("Drawback", "Exemption"), ("Bonded", "Entrepot"),
    ("Consignment", "Consignee"), ("Racking", "Bin"),
    ("Tractor", "Chassis"), ("Dock", "Berth"), ("Dunnage", "Stowage"), ("Feeder", "Transshipment"), ("Quota", "Tariff"),
]

# Same pattern the unit tests use to re-parse content/source/digital-glossary.txt.
LINE = re.compile(r"^(\d+)\.\s+(.+?)\s+`?(/[^/]+/)`?\s+—\s+EN:\s+(.+?)\s+\|\s+VN:\s+(.+)$")


def write_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main(docx_path: str) -> None:
    xml = zipfile.ZipFile(docx_path).read("word/document.xml").decode("utf8")
    paragraphs = []
    for p in re.findall(r"<w:p[ >].*?</w:p>", xml, re.S):
        text = "".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", p)).strip()
        if text:
            paragraphs.append(text)
    (CONTENT / "source").mkdir(parents=True, exist_ok=True)
    (CONTENT / "source" / "digital-glossary.txt").write_text("\n".join(paragraphs) + "\n", encoding="utf-8")

    terms = []
    for text in paragraphs:
        m = LINE.match(text)
        if m:
            n, term, ipa, en, vn = m.groups()
            terms.append({"n": int(n), "term": term, "ipa": ipa, "en": en, "vn": vn})
    assert len(terms) == 80, f"expected 80 terms, found {len(terms)}"

    topic_lookup = {w: t for t, words in TOPIC_OF.items() for w in words.split()}
    names = {t["term"] for t in terms}
    assert set(topic_lookup) == names, set(topic_lookup) ^ names
    for a, b in PAIRS:
        assert a in names and b in names, (a, b)

    write_json(CONTENT / "terms.json", [
        {"id": t["term"].lower(), "code": f"LGX {t['n']:03d}", "term": t["term"], "ipa": t["ipa"],
         "en": t["en"], "topic": topic_lookup[t["term"]]} for t in terms])
    write_json(CONTENT / "translations" / "vi.json", {
        "lang": "vi",
        "entries": [{"termId": t["term"].lower(), "text": t["vn"], "status": "source"} for t in terms]})
    write_json(CONTENT / "topics.json", TOPICS)
    write_json(CONTENT / "pairs.json", [[a.lower(), b.lower()] for a, b in PAIRS])
    print(f"wrote {len(terms)} terms")


if __name__ == "__main__":
    main(sys.argv[1])
