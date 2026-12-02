import { cn } from "@/lib/utils";
import { FormField, FormFieldRow } from "@/components/ui/form-field";
import { FieldError } from "@/components/ui/field-error";
import { Label } from "@/components/ui/label";
import { NumericInput } from "@/components/ui/numeric-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/i18n/I18nProvider";
import { toReminderDays } from "@/lib/subscription-form";
import { DISABLED_REMINDER_DAYS, INHERIT_REMINDER_DAYS, REMINDER_DAYS_OPTIONS, REPEAT_REMINDER_INTERVAL_OPTIONS, REPEAT_REMINDER_SENTENCE_INTERVAL_LABELS, REPEAT_REMINDER_WINDOW_OPTIONS, type RepeatReminderInterval, type RepeatReminderWindow } from "@/types/subscription";
import type { SubscriptionFormState } from "@/types/subscription-form";
import type { SubscriptionFormErrors, SubscriptionFormFieldsProps } from "./subscription-form-fields-model";

type ReminderFieldsProps = Pick<SubscriptionFormFieldsProps, "notificationReminderDays"> & {
  id: (name: string) => string;
  formData: SubscriptionFormState;
  errors: SubscriptionFormErrors;
  update: <K extends keyof SubscriptionFormState>(key: K, value: SubscriptionFormState[K]) => void;
};

/** Reminder controls and their preview use the same form state as the editor. */
export function SubscriptionFormReminderFields({ id, formData, errors, update, notificationReminderDays }: ReminderFieldsProps) {
  const { t, label } = useI18n();
  const repeatReminderSentenceInterval = label(REPEAT_REMINDER_SENTENCE_INTERVAL_LABELS[formData.repeatReminderInterval]);
  const repeatReminderWindowHours =
    formData.repeatReminderWindow === "full" ? null : Number.parseInt(formData.repeatReminderWindow, 10);
  const isReminderDisabled = formData.reminderType === "disabled";
  const isOneTimeBuyout = formData.billingCycle === "one-time" && formData.oneTimeMode === "buyout";
  const reminderDaysForPreview = isReminderDisabled || formData.reminderType === "inherit"
    ? notificationReminderDays
    : toReminderDays(formData);
  const repeatReminderPreview =
    repeatReminderWindowHours === null || reminderDaysForPreview * 24 <= repeatReminderWindowHours
      ? t("subscription.repeatReminderPreview.afterFirst", { interval: repeatReminderSentenceInterval })
      : t("subscription.repeatReminderPreview.finalWindow", { hours: repeatReminderWindowHours });
  return (<>
      {isOneTimeBuyout ? (
        <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-secondary/30 p-3">
          <div className="min-w-0">
            <Label className="text-sm font-medium">{t("subscription.field.reminder")}</Label>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">{t("subscription.oneTimeBuyoutReminderHelp")}</p>
          </div>
          <span className="shrink-0 text-sm font-medium text-muted-foreground">{t("subscription.reminderDisabledStatus")}</span>
        </div>
      ) : (
        <div className="grid gap-3">
          <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-secondary/30 p-3">
            <div className="min-w-0">
              <Label htmlFor={id("reminderEnabled")} className="cursor-pointer text-sm font-medium">
                {t("subscription.field.reminder")}
              </Label>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                {isReminderDisabled ? t("subscription.reminderDisabledHelp") : t("subscription.reminderEnabledHelp")}
              </p>
            </div>
            <Switch
              id={id("reminderEnabled")}
              checked={!isReminderDisabled}
              onCheckedChange={(checked) => {
                if (checked) {
                  update("reminderType", "inherit");
                  update("reminderDays", String(INHERIT_REMINDER_DAYS));
                  update("repeatReminderEnabled", false);
                } else {
                  update("reminderType", "disabled");
                  update("reminderDays", String(DISABLED_REMINDER_DAYS));
                  update("repeatReminderEnabled", false);
                }
              }}
              aria-label={t("subscription.field.reminder")}
            />
          </div>

          {!isReminderDisabled ? (
            <>
              <div className="grid gap-2">
                <div className="flex flex-col gap-3 sm:flex-row">
                  <Select
                    value={formData.reminderType === "custom" ? "custom" : formData.reminderType === "inherit" ? String(INHERIT_REMINDER_DAYS) : formData.reminderDays}
                    onValueChange={(value) => {
                      if (value === "custom") {
                        update("reminderType", "custom");
                      } else if (value === String(INHERIT_REMINDER_DAYS)) {
                        update("reminderType", "inherit");
                        update("reminderDays", String(INHERIT_REMINDER_DAYS));
                      } else {
                        update("reminderType", "preset");
                        update("reminderDays", value);
                      }
                    }}
                  >
                    <SelectTrigger
                      id={id("reminderDays")}
                      className={cn(
                        "w-full border-border bg-secondary sm:flex-1",
                        errors.reminderDays && "border-destructive focus:ring-destructive/40",
                      )}
                      aria-invalid={Boolean(errors.reminderDays)}
                      aria-describedby={errors.reminderDays ? id("reminder-error") : undefined}
                      aria-label={t("subscription.field.reminder")}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={String(INHERIT_REMINDER_DAYS)}>
                        {t("subscription.reminderInherit", { days: notificationReminderDays })}
                      </SelectItem>
                      {REMINDER_DAYS_OPTIONS.map((option) => (
                        <SelectItem key={option.value} value={option.value.toString()}>
                          {label(option.labels)}
                        </SelectItem>
                      ))}
                      <SelectItem value="custom">{t("subscription.reminderCustom")}</SelectItem>
                    </SelectContent>
                  </Select>

                  {formData.reminderType === "custom" && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm text-muted-foreground whitespace-nowrap">{t("subscription.reminderBefore")}</span>
                      <NumericInput
                        name={id("customReminderDays")} allowNegative={false}
                        decimalScale={0}
                        inputMode="numeric" enterKeyHint="next"
                        placeholder={t("subscription.daysPlaceholder")}
                        value={formData.customReminderDays}
                        onRawValueChange={(value: string) => update("customReminderDays", value)}
                        aria-invalid={Boolean(errors.reminderDays)}
                        aria-describedby={errors.reminderDays ? id("reminder-error") : undefined}
                        className="w-20 border-border bg-secondary"
                      />
                      <span className="text-sm text-muted-foreground">{t("subscription.daysUnit")}</span>
                    </div>
                  )}
                </div>
                <FieldError id={id("reminder-error")} message={errors.reminderDays} />
              </div>

              <div className="flex items-center gap-2">
                <Label htmlFor={id("repeatReminderEnabled")} className="text-sm text-muted-foreground cursor-pointer">
                  {t("subscription.repeatReminder")}
                </Label>
                <Switch
                  id={id("repeatReminderEnabled")}
                  checked={formData.repeatReminderEnabled}
                  onCheckedChange={(checked) => update("repeatReminderEnabled", checked)}
                />
              </div>

              {formData.repeatReminderEnabled && (
                <FormFieldRow
                  alignAt="sm"
                  className="rounded-lg border border-border bg-secondary/30 p-3"
                  rowClassName="sm:grid-cols-2"
                >
                  <FormField id={id("repeatReminderInterval")} label={t("subscription.repeatReminderInterval")}>
                    {({ id: fieldId }) => (
                      <Select
                        value={formData.repeatReminderInterval}
                        onValueChange={(value) => update("repeatReminderInterval", value as RepeatReminderInterval)}
                      >
                        <SelectTrigger id={fieldId} className="border-border bg-secondary">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {REPEAT_REMINDER_INTERVAL_OPTIONS.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {label(option.labels)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </FormField>
                  <FormField
                    id={id("repeatReminderWindow")}
                    label={t("subscription.repeatReminderWindow")}
                    description={repeatReminderPreview}
                  >
                    {({ id: fieldId, describedBy }) => (
                      <Select
                        value={formData.repeatReminderWindow}
                        onValueChange={(value) => update("repeatReminderWindow", value as RepeatReminderWindow)}
                      >
                        <SelectTrigger id={fieldId} className="border-border bg-secondary" aria-describedby={describedBy}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {REPEAT_REMINDER_WINDOW_OPTIONS.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {label(option.labels)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </FormField>
                </FormFieldRow>
              )}
            </>
          ) : null}
        </div>
      )}

  </>);
}
