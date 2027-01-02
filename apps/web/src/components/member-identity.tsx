import { UserRound } from "lucide-react";
import type { SharingSeat } from "@renewlet/shared/schemas/sharing";
import { ContactIcon } from "@/components/member-contact-icon";
import { inferLegacyContactType } from "@/lib/sharing-seat-draft";
import { useI18n } from "@/i18n/I18nProvider";
import { toast } from "@/components/ui/sonner";
import { copyTextToClipboard } from "@/shared/browser/clipboard";

const collator = new Intl.Collator("zh-CN", { numeric: true, sensitivity: "base" });
export function compareNames(a: string, b: string) {
  return Number(/^\d/.test(a)) - Number(/^\d/.test(b)) || collator.compare(a, b);
}
function contactKey(seat: SharingSeat) {
  return JSON.stringify([seat.contactType || inferLegacyContactType(seat.contact), seat.contact?.trim()]);
}
type Entry = { seat: SharingSeat; profile: string };
export function identityKey({ seat, profile }: Entry) {
  return profile || (seat.contact?.trim() ? contactKey(seat) : seat.id);
}
export function buildIdentities(rows: Entry[]) {
  const groups = new Map<string, Map<string, SharingSeat>>();
  for (const row of rows) {
    if (!row.seat.contact?.trim()) continue;
    const key = identityKey(row);
    const contacts = groups.get(key) ?? new Map<string, SharingSeat>();
    contacts.set(contactKey(row.seat), row.seat);
    groups.set(key, contacts);
  }
  return groups;
}

export function MemberIdentity({
  contacts,
  span,
  fallback,
}: {
  contacts: Pick<SharingSeat, "id" | "contact" | "contactType">[];
  span: number;
  fallback: string;
}) {
  const { t } = useI18n();
  return (
    <td rowSpan={span} className="member-contacts">
      {contacts.length ? (
        contacts.map((seat) => (
          <button
            key={seat.id}
            className="member-contact"
            title={seat.contact ?? ""}
            onClick={async () => {
              const result = await copyTextToClipboard(seat.contact?.trim() ?? "");
              toast[result.ok ? "success" : "error"](t(result.ok ? "sharing.copySuccess" : "sharing.copyFailed"));
            }}
          >
            <ContactIcon seat={seat} />
            <span className="truncate">{seat.contact}</span>
          </button>
        ))
      ) : (
        <span className="member-fallback">
          <UserRound size={16} className="shrink-0 text-muted-foreground" aria-label={t("sharing.memberName")} />
          <span className="truncate" title={fallback}>
            {fallback}
          </span>
        </span>
      )}
    </td>
  );
}
