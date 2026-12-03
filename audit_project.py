from datetime import datetime
from pathlib import Path
import re

IGNORED_DIRS = {".git", "node_modules", ".venv", "__pycache__", ".github"}


def should_ignore(path: Path, base_dir: Path) -> bool:
    try:
        rel_parts = path.relative_to(base_dir).parts
    except ValueError:
        return True
    return any(part in IGNORED_DIRS for part in rel_parts)


def check_firebase_system(base_dir: Path, lines: list[str]) -> None:
    lines.append("=== 1. فحص ملف firebase-system.js ===")
    fb_file = base_dir / "firebase-system.js"
    if not fb_file.exists():
        lines.append("❌ ملف firebase-system.js غير موجود في الجذر.")
        return

    content = fb_file.read_text(encoding="utf-8", errors="replace")
    lines.append("✅ ملف firebase-system.js موجود.")

    placeholders = ["APP_ID_FOR_system", "YOUR_API_KEY", "REPLACE_ME"]
    found_placeholders = [p for p in placeholders if p in content]
    if found_placeholders:
        lines.append(
            f"⚠️ تحذير: توجد قيم مؤقتة داخل firebase-system.js: {', '.join(found_placeholders)}"
        )
    else:
        lines.append("✅ لا توجد قيم مؤقتة شائعة داخل firebase-system.js.")

    for marker in ["initializeApp", "getDatabase", "onValue"]:
        exists = marker in content
        status = "✅" if exists else "⚠️"
        lines.append(
            f"{status} استخدام {marker}: {'موجود' if exists else 'غير ظاهر'}"
        )


def check_html_files(base_dir: Path, lines: list[str]) -> None:
    lines.append("\n=== 2. فحص ملفات HTML والروابط والمسارات ===")
    html_files = sorted(
        p for p in base_dir.rglob("*.html") if not should_ignore(p, base_dir)
    )
    if not html_files:
        lines.append("⚠️ لا توجد ملفات .html في المشروع.")
        return

    for html_path in html_files:
        rel_name = html_path.relative_to(base_dir).as_posix()
        content = html_path.read_text(encoding="utf-8", errors="replace")
        line_count = len(content.splitlines())
        lines.append(f"\n📄 {rel_name} ({line_count} سطر)")

        if "firebase-system.js" not in content:
            lines.append("   ⚠️ لا يذكر firebase-system.js في هذا الملف.")

        attr_matches = re.findall(
            r'(?:href|src)=["\']([^"\']+)["\']', content
        )
        for target in attr_matches:
            if target.startswith((
                "http://",
                "https://",
                "#",
                "mailto:",
                "tel:",
                "javascript:",
                "data:",
            )):
                continue

            clean_target = target.split("?", 1)[0].split("#", 1)[0]
            if not clean_target:
                continue

            if clean_target.startswith("/"):
                lines.append(
                    f"   ⚠️ مسار مطلق يبدأ بـ '/' (قد يسبب 404 على GitHub Pages): {target}"
                )
                continue

            resolved = (html_path.parent / clean_target).resolve()
            if not resolved.exists():
                lines.append(f"   ❌ مسار أو رابط غير موجود: {target}")


def main() -> None:
    base_dir = Path(".").resolve()
    report_file = base_dir / "audit_report.txt"
    timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    report_lines: list[str] = [
        f"تاريخ الفحص: {timestamp}",
        f"مسار المشروع: {base_dir}",
        "",
    ]

    index_file = base_dir / "index.html"
    report_lines.append(
        "✅ index.html موجود في الجذر."
        if index_file.exists()
        else "❌ تنبيه: index.html غير موجود في الجذر."
    )

    check_firebase_system(base_dir, report_lines)
    check_html_files(base_dir, report_lines)
    report_lines.append("\nاكتمل الفحص.")

    full_report = "\n".join(report_lines)
    print(full_report)

    report_file.write_text(full_report, encoding="utf-8")
    print(f"\n💾 تم حفظ التقرير في: {report_file.name}")


if __name__ == "__main__":
    main()