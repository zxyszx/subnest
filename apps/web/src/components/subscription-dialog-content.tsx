// 单次 open session 独占表单草稿；本层只编排字段、自动日期和提交转换，不拥有 Radix modal 生命周期。
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SubscriptionFormFields } from "@/components/subscription-form-fields";
import {
  createSubscriptionFormLoadingSlots,
  SubscriptionFormScaffold,
  type SubscriptionFormLoadingStructure,
} from "@/components/subscription-form-scaffold";
import {
  costSharingCollectionReminderIsAllowedForBillingCycle,
  getSubscriptionFormValidationIssues,
  normalizeTagsArray,
  parseTagsInput,
  subscriptionFormValidationIssuesToErrors,
  toSubscriptionFormSubmission,
} from "@/lib/subscription-form";
import { useCustomConfigState } from "@/contexts/CustomConfigContext";
import { useExchangeRates } from "@/hooks/use-exchange-rates";
import { useSubscriptionDialogSession } from "@/hooks/use-subscription-dialog-session";
import { useSubscriptionFormAutoDates } from "@/hooks/use-subscription-form-auto-dates";
import { useManagedCurrencyOptions } from "@/hooks/use-managed-currency-options";
import { useDeferredDialogInitialFocus } from "@/hooks/use-deferred-dialog-initial-focus";
import { useSettings } from "@/hooks/use-settings";
import {
  DEFAULT_NOTIFICATION_REMINDER_DAYS,
  DISABLED_REMINDER_DAYS,
  type Subscription,
  type SubscriptionCollectionItem,
} from "@/types/subscription";
import type { SubscriptionFormState } from "@/types/subscription-form";
import { useI18n } from "@/i18n/I18nProvider";
import { todayDateOnlyInTimeZone } from "@/lib/time/date-only";
import { getSystemTimeZone } from "@/lib/time/time-zone";
import { getDisplayErrorMessage } from "@/lib/display-error";
import { withCurrentSubscriptionFormOptions } from "@/lib/subscription-form-config";
import type { SubscriptionDialogContentProps } from "@/components/subscription-dialog-types";
import { newszxcnService } from "@/services/newszxcn-service";

type SubscriptionFormLoadingPreview = Subscription | SubscriptionCollectionItem | SubscriptionFormState | null;

function resolveLoadingStructure(preview: SubscriptionFormLoadingPreview): SubscriptionFormLoadingStructure {
  if (!preview) {
    return { cycle: "recurring", reminderEnabled: true, repeatReminderEnabled: false };
  }
  if ("oneTimeMode" in preview) {
    return {
      cycle: preview.billingCycle === "custom"
        ? "custom"
        : preview.billingCycle !== "one-time"
          ? "recurring"
          : preview.oneTimeMode === "term"
            ? "one-time-fixed-term"
            : "one-time-buyout",
      reminderEnabled: preview.reminderType !== "disabled",
      repeatReminderEnabled: preview.repeatReminderEnabled,
    };
  }
  return {
    cycle: preview.billingCycle === "custom"
      ? "custom"
      : preview.billingCycle !== "one-time"
        ? "recurring"
        : "oneTimeTermCount" in preview && typeof preview.oneTimeTermCount === "number"
          ? "one-time-fixed-term"
          : "one-time-buyout",
    reminderEnabled: preview.reminderDays !== DISABLED_REMINDER_DAYS,
    repeatReminderEnabled:
      "repeatReminderEnabled" in preview && preview.repeatReminderEnabled,
  };
}

export function SubscriptionDialogContent(props: SubscriptionDialogContentProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [managedShareSetupPending, setManagedShareSetupPending] = useState(false);
  const { config } = useCustomConfigState();
  const { data: settings } = useSettings();
  const { t, locale } = useI18n();
  const initialCreateSubscription = props.mode === "create" ? props.initialSubscription ?? null : null;
  const isCloneCreateMode = Boolean(initialCreateSubscription);
  const statisticCurrency = settings?.defaultCurrency ?? "CNY";
  const notificationReminderDays = settings?.notificationReminderDays ?? DEFAULT_NOTIFICATION_REMINDER_DAYS;
  const { convert: convertCurrency } = useExchangeRates(settings?.exchangeRateProvider);

  // 统计货币可能已被货币管理禁用；新建草稿必须选择第一个仍可提交的货币。
  const enabledCurrencyValues = useMemo(
    () => config.currencies.filter((currency) => currency.enabled !== false).map((currency) => currency.value),
    [config.currencies],
  );
  const defaultCreateCurrency = useMemo(() => {
    if (enabledCurrencyValues.includes(statisticCurrency)) return statisticCurrency;
    return enabledCurrencyValues[0] ?? statisticCurrency;
  }, [enabledCurrencyValues, statisticCurrency]);
  const editSubscription = props.mode === "edit" ? props.subscription : null;
  const billingReferenceDate = useMemo(
    () => todayDateOnlyInTimeZone(new Date(), settings?.timezone ?? getSystemTimeZone("UTC")),
    [settings?.timezone],
  );
  const {
    formData,
    setFormData,
    logoUploadStatus,
    setLogoUploadStatus,
    submitError,
    setSubmitError,
    formErrors,
    setFormErrors,
    clearFieldError,
    handleFieldChange,
  } = useSubscriptionDialogSession({
    mode: props.mode,
    open: props.open,
    editSubscription,
    initialSubscription: initialCreateSubscription,
    defaultCreateCurrency,
    enabledCurrencyValues,
  });
  const resolveInitialFocus = useCallback(
    () => formRef.current?.querySelector<HTMLElement>('input:not([type="hidden"]):not([disabled])') ?? null,
    [],
  );
  useDeferredDialogInitialFocus(props.open, props.loading !== true, "subscription-form", resolveInitialFocus);
  const idPrefix = props.mode === "edit" ? "edit-" : "";
  // 主表单和家庭共享成员管理器复用同一选项数组，避免嵌套弹层在顺序或禁用当前项回显上分叉。
  const currencyOptions = useManagedCurrencyOptions({
    currencies: config.currencies,
    includeDisabledCurrent: formData.currency,
    locale,
  });
  const collectionReminderAllowed = costSharingCollectionReminderIsAllowedForBillingCycle({
    billingCycle: formData.billingCycle,
    oneTimeMode: formData.oneTimeMode,
  });
  const collectionReminderEnabled = formData.costSharing?.collectionReminder?.enabled ?? false;
  const formConfig = useMemo(
    () => withCurrentSubscriptionFormOptions(config, formData),
    [config, formData],
  );

  useEffect(() => {
    if (collectionReminderAllowed || !collectionReminderEnabled) return;
    // 买断 one-time 没有可推进的收款周期；草稿进入该模式时立即关闭，避免提交阶段出现一个不会生效的开关。
    setFormData((previous) => {
      if (
        costSharingCollectionReminderIsAllowedForBillingCycle(previous)
        || !previous.costSharing?.collectionReminder?.enabled
      ) {
        return previous;
      }
      return {
        ...previous,
        costSharing: {
          ...previous.costSharing,
          collectionReminder: { ...previous.costSharing.collectionReminder, enabled: false },
        },
      };
    });
  }, [collectionReminderAllowed, collectionReminderEnabled, setFormData]);

  useSubscriptionFormAutoDates(formData, setFormData, billingReferenceDate);

  useEffect(() => {
    const firstErrorField = Object.keys(formErrors)[0];
    if (!firstErrorField) return;
    let secondFrame = 0;
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        const form = formRef.current;
        if (!form) return;
        const target = form.querySelector<HTMLElement>(
          `[data-subscription-validation-field="${firstErrorField}"], [aria-invalid="true"]:not([disabled])`,
        );
        if (!target) return;
        target.scrollIntoView?.({
          behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
          block: "center",
        });
        target.focus({ preventScroll: true });
      });
    });
    return () => {
      window.cancelAnimationFrame(firstFrame);
      window.cancelAnimationFrame(secondFrame);
    };
  }, [formErrors]);

  const getSubmissionFormData = useCallback(() => {
    const pendingTags = Array.from(
      formRef.current?.querySelectorAll<HTMLInputElement>("[data-subscription-tag-pending-input]") ?? [],
    ).flatMap((input) => parseTagsInput(input.value));
    const platformName = formData.platformName.trim() || "__unbound__";
    return {
      ...formData,
      // 旧数据可能没有独立服务名称；提交时回退到平台名称，保持兼容。
      name: formData.name.trim() || formData.platformName.trim(),
      platformName,
      tags: pendingTags.length === 0
        ? formData.tags
        : normalizeTagsArray([...formData.tags, ...pendingTags]),
    };
  }, [formData]);

  const validateForm = useCallback(
    (nextFormData: SubscriptionFormState) => (
      subscriptionFormValidationIssuesToErrors(getSubscriptionFormValidationIssues(nextFormData), t)
    ),
    [t],
  );

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (props.mode === "edit" && props.scope === "family-sharing" &&
        !(event.nativeEvent as SubmitEvent).submitter?.hasAttribute("data-family-save")) return;
    if (logoUploadStatus === "uploading" || submitting) return;

    const submissionFormData = getSubmissionFormData();
    if (submissionFormData !== formData) {
      // 提交是标签输入状态进入订阅草稿的最后边界；不能要求用户必须先按 Enter 或触发 blur。
      setFormData(submissionFormData);
    }

    const nextErrors = validateForm(submissionFormData);
    const normalizedPlatformName = submissionFormData.platformName.trim().toLocaleLowerCase();
    const accountNumber = Number.parseInt(submissionFormData.accountNumber, 10);
    const platformAccountAlreadyAdded = normalizedPlatformName !== ""
      && Number.isInteger(accountNumber)
      && (props.platformSuggestions ?? []).some((platform) => (
        platform.name.trim().toLocaleLowerCase() === normalizedPlatformName
        && platform.accounts?.some((account) => (
          account.accountNumber === accountNumber && account.id !== editSubscription?.id
        ))
      ));
    if (platformAccountAlreadyAdded) {
      nextErrors.accountNumber = t("subscription.accountNumberOccupied", { number: accountNumber });
    }
    if (Object.keys(nextErrors).length > 0) {
      setFormErrors(nextErrors);
      setSubmitError(null);
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]:not([disabled])')?.focus();
      return;
    }

    setFormErrors({});
    const submission = toSubscriptionFormSubmission(submissionFormData);
    if (!submission) {
      setSubmitError(t("subscription.formIncomplete"));
      return;
    }
    setSubmitError(null);

    if (props.mode === "edit" && !props.subscription) return;
    setSubmitting(true);
    try {
      if (submissionFormData.familySharing.enabled && submissionFormData.familySharing.verificationMode) {
        if (submissionFormData.familySharing.verificationMode === "totp" && submission.familySharing) submission.familySharing.verificationLink = "";
        if (submissionFormData.familySharing.verificationMode === "none" && submission.familySharing) submission.familySharing.verificationLink = "";
        if (submissionFormData.familySharing.verificationMode === "email" && submission.familySharing && ((props.mode === "edit" && props.scope === "family-sharing") || !submission.familySharing.verificationLink)) {
          const mailboxId = submissionFormData.familySharing.mailboxId;
          if (!mailboxId) throw new Error(t("sharing.selectMailboxPlaceholder"));
          const ids = submissionFormData.familySharing.folderIds ?? [];
          if (!ids.length) throw new Error(t("sharing.memberFolders"));
          const { items } = await newszxcnService.folders(mailboxId);
          if (!ids.every(id => items.some(folder => folder.id === id))) throw new Error(t("sharing.memberFolders"));
        }
        submission.extra = { ...editSubscription?.extra, familyVerification: {
          mode: submissionFormData.familySharing.verificationMode,
          totpAccountId: submissionFormData.familySharing.verificationMode === "totp" ? submissionFormData.familySharing.totpAccountId : "",
          windowMinutes: submissionFormData.familySharing.windowMinutes ?? 30,
          folderIds: submissionFormData.familySharing.verificationMode === "email" ? submissionFormData.familySharing.folderIds ?? [] : [],
          mailboxId: submissionFormData.familySharing.verificationMode === "email" ? submissionFormData.familySharing.mailboxId : "",
        } };
      }
      await props.onSubmit(submission);
      setFormErrors({});
      props.onRequestClose();
    } catch (error) {
      setSubmitError(getDisplayErrorMessage(error, t("common.unknown")));
    } finally {
      setSubmitting(false);
    }
  };

  const submitDisabled = logoUploadStatus === "uploading" || submitting || managedShareSetupPending;
  const firstFormError = Object.values(formErrors).find((message) => Boolean(message));
  const actionError = submitError ?? (firstFormError
    ? t("subscription.validation.summary", { message: firstFormError })
    : null);
  const loadingPreview = props.mode === "create"
    ? props.initialSubscription ?? props.loadingPreview ?? formData
    : props.loadingPreview;
  const loadingSlots = props.loading
    ? createSubscriptionFormLoadingSlots({
        label: t("common.loading"),
        structure: resolveLoadingStructure(loadingPreview),
      })
    : null;

  return (
    <SubscriptionFormScaffold
      formRef={formRef}
      onSubmit={handleSubmit}
      noValidate
      data-testid={props.loading ? "subscription-form-data-loading" : undefined}
      fields={loadingSlots?.fields ?? (
        <SubscriptionFormFields
          idPrefix={idPrefix}
          subscriptionId={editSubscription?.id}
          config={formConfig}
          formData={formData}
          setFormData={setFormData}
          currencyOptions={currencyOptions}
          availableTags={props.availableTags}
          platformSuggestions={props.platformSuggestions}
          onLogoUploadStatusChange={setLogoUploadStatus}
          onFieldChange={handleFieldChange}
          errors={formErrors}
          onClearFieldError={clearFieldError}
          notificationReminderDays={notificationReminderDays}
          costSharingCurrencyConvert={convertCurrency}
          onNestedDialogOpenChange={props.onNestedDialogOpenChange}
          onManagedShareSetupPendingChange={setManagedShareSetupPending}
          familySharingOnly={props.mode === "edit" && props.scope === "family-sharing"}
        />
      )}
      actions={loadingSlots?.actions ?? (
        <>
          {actionError ? (
            <p aria-live="polite" className="flex w-full min-w-0 items-center justify-center gap-2 wrap-break-word text-center text-sm text-destructive sm:mr-auto sm:w-auto sm:justify-start sm:text-left">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {actionError}
            </p>
          ) : null}
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={props.onRequestClose}
            className="w-full border-border sm:w-auto"
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="submit"
            data-family-save=""
            disabled={submitDisabled}
            className="w-full bg-primary text-primary-foreground hover:bg-primary-glow sm:w-auto"
          >
            {logoUploadStatus === "uploading" || submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {props.mode === "create"
              ? isCloneCreateMode
                ? t("subscription.cloneSubmit")
                : t("subscription.dialogCreateSubmit")
              : props.scope === "family-sharing"
                ? t("sharing.saveAccount")
                : t("subscription.dialogEditSubmit")}
          </Button>
        </>
      )}
    />
  );
}
