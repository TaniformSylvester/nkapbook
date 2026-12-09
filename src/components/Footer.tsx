import Link from "next/link";
import { fill, type Dict } from "@/i18n";
import { OPERATOR, OPERATOR_PLACE } from "@/lib/site";

export function Footer({ t }: { t: Dict }) {
  return (
    <footer className="wrap footer small muted">
      <Link href="/contact">{t.footer.contact}</Link>
      <span aria-hidden="true">·</span>
      <Link href="/privacy">{t.footer.privacy}</Link>
      <span aria-hidden="true">·</span>
      <Link href="/terms">{t.footer.terms}</Link>
      <span className="footer-operator">{fill(t.footer.operator, { operator: OPERATOR, place: OPERATOR_PLACE })}</span>
    </footer>
  );
}
