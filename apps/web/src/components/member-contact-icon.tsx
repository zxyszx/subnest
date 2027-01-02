import { Mail, Phone, ShoppingBag } from "lucide-react";
import type { SharingSeat } from "@renewlet/shared/schemas/sharing";
import { useI18n } from "@/i18n/I18nProvider";
import { inferLegacyContactType } from "@/lib/sharing-seat-draft";

export function ContactIcon({ seat }: { seat?: Pick<SharingSeat, "contact" | "contactType"> | undefined }) {
  const { t } = useI18n();
  const type = seat?.contactType || inferLegacyContactType(seat?.contact);
  const cls = "size-4 shrink-0";
  if (type === "wechat")
    return <img className={cls} alt={t("sharing.wechat")} src="/icons/payment-methods/wechat.svg" />;
  if (type === "telegram")
    return (
      <svg className={cls} viewBox="0 0 24 24" role="img" aria-label={t("sharing.telegram")}>
        <circle cx="12" cy="12" r="12" fill="#229ed9" />
        <path
          fill="white"
          d="M5 11.6 18 6.5q1-.4.8 1l-2 10q-.2 1-1.3.4l-4.1-3q-.8-.6.1-1.4l4.3-4.1-6.5 4.1q-.6.4-1.3.1l-3-1q-1-.4 0-1"
        />
      </svg>
    );
  if (type === "ns")
    return (
      <span aria-label={t("sharing.ns")} className="text-xs font-black">
        {t("sharing.nsMark")}
      </span>
    );
  if (type === "xianyu")
    return <ShoppingBag className="size-4 shrink-0 text-amber-500" aria-label={t("sharing.xianyu")} />;
  if (type === "email") return <Mail className={cls} aria-label={t("sharing.email")} />;
  if (type === "phone") return <Phone className={cls} aria-label={t("sharing.phone")} />;
  return null;
}
