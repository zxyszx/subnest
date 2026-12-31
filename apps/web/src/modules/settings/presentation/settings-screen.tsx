import { lazy, Suspense, useMemo, useState } from "react";
import { Languages, Palette } from "lucide-react";
import { BackToTopFloatButton } from "@/components/back-to-top-float-button";
import { Header } from "@/components/header";
import InterfaceStyleSelector from "@/components/interface-style-selector";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useI18n } from "@/i18n/I18nProvider";
import { isLocalePreference } from "@renewlet/shared/i18n-config";
import { cn } from "@/lib/utils";
import { useSettingsFormController } from "../application/use-settings-form-controller";
import { AccessSecuritySection } from "./access-security-section";
import { AccountSettingsSection } from "./account-settings-section";
import {
  DeferredSettingsAdvancedSections,
  preloadSettingsAdvancedSections,
} from "./settings-advanced-sections-loader";
import { ADVANCED_SETTINGS_SECTION_IDS, isAdvancedSettingsSection } from "./settings-section-groups";
import {
  DesktopSettingsSectionNav,
  MobileSettingsSectionDrawer,
  SETTINGS_SECTION_GROUPS,
  createSettingsSections,
  useSettingsSectionNavigation,
  useUnsavedChangesGuard,
} from "./settings-section-navigation";
import {
  SETTINGS_SECTION_FRAME_CLASS,
  SETTINGS_SECTION_SCROLL_CLASS,
  settingsLayout,
} from "./settings-layout";
import { CheckboxSettingRow, LoadingButtonContent } from "./settings-shared-controls";
import { SettingsSectionHeader } from "./settings-section-header";

const ThemeSelector = lazy(() => import("@/components/theme-selector").then(({ ThemeSelector }) => ({ default: ThemeSelector })));

/** 设置页同步层只保留首屏区块、目录和统一保存状态；低频高级区块按滚动/导航 intent 装载。 */
export function SettingsScreen() {
  const { t, previewLocalePreference } = useI18n();
  const controller = useSettingsFormController();
  const {
    settings,
    effectiveThemeMode,
    accountEmail,
    canManageUsers,
    canAccessPocketBaseAdmin,
    updateSetting,
    monthlyBudgetError,
    hasUnsavedChanges,
    handleSaveChanges,
    handleDiscardChanges,
    handleThemeModeChange,
    handleThemeVariantChange,
    handleThemeCustomColorChange,
    isSavingSettings,
    authSecurity,
    password,
    passwordResetEnabled,
    sensitiveAccountActionsDisabled,
    sensitiveAccountActionsDemoDisabled,
  } = controller;
  const {
    passwordDialogOpen,
    setPasswordDialogOpen,
    handlePasswordDialogOpenChange,
    currentPassword,
    setCurrentPassword,
    newPassword,
    setNewPassword,
    confirmPassword,
    setConfirmPassword,
    isUpdatingPassword,
    updatePassword,
  } = password;
  const [mobileSectionNavOpen, setMobileSectionNavOpen] = useState(false);
  const settingsSections = useMemo(
    () => createSettingsSections({ canManageAccessSecurity: authSecurity.canManage, canManageSharedInboxes: canManageUsers }),
    [authSecurity.canManage, canManageUsers],
  );
  const {
    activeSectionId,
    handleSectionClick,
    markDeferredSectionsReady,
  } = useSettingsSectionNavigation(settingsSections, {
    deferredSectionIds: ADVANCED_SETTINGS_SECTION_IDS,
    mode: "paged",
  });
  const unsavedChangesGuard = useUnsavedChangesGuard(hasUnsavedChanges, handleDiscardChanges);
  const handleLocaleChange = (value: string) => {
    if (!isLocalePreference(value)) return;
    updateSetting("localePreference", value);
    previewLocalePreference(value);
  };
  const handleSectionIntent = (id: Parameters<typeof handleSectionClick>[0]) => {
    if (isAdvancedSettingsSection(id)) preloadSettingsAdvancedSections();
  };
  const activeSection = settingsSections.find((section) => section.id === activeSectionId) ?? settingsSections[0];
  const activeSectionGroup = SETTINGS_SECTION_GROUPS.find((group) => group.id === activeSection?.group);
  const sectionClassName = (id: typeof activeSectionId, baseClassName: string) => cn(
    baseClassName,
    activeSectionId !== id && "hidden",
  );

  return (
    <div className="app-page flex flex-col bg-background">
      <Header />

      <main className={cn("flex-1", hasUnsavedChanges && "h5-bottom-bar-space")} data-testid="settings-main">
        <div className="app-main mx-auto max-w-384">
          <div className={settingsLayout.pageGrid} data-testid="settings-page-layout">
            <aside className="hidden lg:block" data-testid="settings-section-nav-aside">
              <DesktopSettingsSectionNav
                sections={settingsSections}
                activeSectionId={activeSectionId}
                onSectionClick={handleSectionClick}
                onSectionIntent={handleSectionIntent}
              />
            </aside>

            <div className={settingsLayout.content} data-testid="settings-section-content">
              <MobileSettingsSectionDrawer
                sections={settingsSections}
                activeSectionId={activeSectionId}
                onSectionClick={handleSectionClick}
                onSectionIntent={handleSectionIntent}
                open={mobileSectionNavOpen}
                onOpenChange={setMobileSectionNavOpen}
              />

              <div className={settingsLayout.desktopHeader} data-testid="settings-current-section-header">
                <p className="text-xs font-semibold text-muted-foreground">
                  {activeSectionGroup ? t(activeSectionGroup.labelKey) : t("settings.title")}
                </p>
                <h1 className="mt-1 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                  {activeSection ? t(activeSection.labelKey) : t("settings.title")}
                </h1>
              </div>

              <AccountSettingsSection
                id="settings-account"
                className={sectionClassName("settings-account", SETTINGS_SECTION_SCROLL_CLASS)}
                accountEmail={accountEmail}
                canManageUsers={canManageUsers}
                canAccessPocketBaseAdmin={canAccessPocketBaseAdmin}
                passwordResetEnabled={passwordResetEnabled}
                passwordDialogOpen={passwordDialogOpen}
                setPasswordDialogOpen={setPasswordDialogOpen}
                handlePasswordDialogOpenChange={handlePasswordDialogOpenChange}
                currentPassword={currentPassword}
                setCurrentPassword={setCurrentPassword}
                newPassword={newPassword}
                setNewPassword={setNewPassword}
                confirmPassword={confirmPassword}
                setConfirmPassword={setConfirmPassword}
                isUpdatingPassword={isUpdatingPassword}
                updatePassword={updatePassword}
                passwordDisabled={sensitiveAccountActionsDisabled}
                accountSecurityDemoDisabled={sensitiveAccountActionsDemoDisabled}
              />

              <AccessSecuritySection
                id="settings-access-security"
                className={sectionClassName("settings-access-security", SETTINGS_SECTION_SCROLL_CLASS)}
                controller={authSecurity}
              />

              <section id="settings-appearance" className={sectionClassName("settings-appearance", SETTINGS_SECTION_FRAME_CLASS)}>
                <SettingsSectionHeader
                  icon={<Palette className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />}
                  title={t("settings.appearance")}
                />
                <InterfaceStyleSelector />
                <Suspense fallback={<div className="min-h-32" aria-busy="true" />}><ThemeSelector
                  mode={effectiveThemeMode}
                  variant={settings.themeVariant}
                  customColor={settings.themeCustomColor}
                  onModeChange={handleThemeModeChange}
                  onVariantChange={handleThemeVariantChange}
                  onCustomColorChange={handleThemeCustomColorChange}
                /></Suspense>
              </section>

              <section id="settings-display" className={sectionClassName("settings-display", SETTINGS_SECTION_FRAME_CLASS)}>
                <SettingsSectionHeader
                  icon={<Languages className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />}
                  title={t("settings.display")}
                />
                <div className="grid gap-4">
                  <div className="grid gap-2">
                    <Label htmlFor="locale">{t("settings.language")}</Label>
                    <Select value={settings.localePreference} onValueChange={handleLocaleChange}>
                      <SelectTrigger id="locale" className="w-full border-border bg-secondary sm:w-[min(14rem,100%)]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto">{t("locale.auto")}</SelectItem>
                        <SelectItem value="zh-CN">{t("locale.zhCN")}</SelectItem>
                        <SelectItem value="en-US">{t("locale.enUS")}</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">{t("settings.languageHelp")}</p>
                  </div>
                  <CheckboxSettingRow
                    id="showExpired"
                    checked={settings.showExpired}
                    onCheckedChange={(checked) => updateSetting("showExpired", checked)}
                    label={t("settings.showExpired")}
                    description={t("settings.showExpiredHelp")}
                  />
                </div>
              </section>

              <DeferredSettingsAdvancedSections
                controller={controller}
                activeSectionId={activeSectionId}
                onReady={markDeferredSectionsReady}
              />
            </div>
          </div>
        </div>
      </main>

      <BackToTopFloatButton
        bottomOffsetClassName={hasUnsavedChanges
          ? "bottom-[calc(11rem+env(safe-area-inset-bottom))] sm:bottom-[calc(5.75rem+env(safe-area-inset-bottom))]"
          : undefined}
      />

      <AlertDialog open={unsavedChangesGuard.pendingLeave} onOpenChange={(open) => {
        if (!open) unsavedChangesGuard.cancelLeave();
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("settings.unsavedLeaveTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("settings.unsavedLeaveDescription")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={unsavedChangesGuard.confirmLeave}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {t("settings.unsavedLeaveConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {hasUnsavedChanges ? (
        <div
          className="h5-bottom-bar fixed bottom-0 left-0 right-0 z-40 border-t border-border bg-card/95 shadow-[0_-8px_30px_rgba(0,0,0,0.08)] backdrop-blur-sm"
          data-testid="settings-save-bar"
        >
          <div className="mx-auto flex max-w-384 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            {monthlyBudgetError ? (
              <button type="button" onClick={() => handleSectionClick("settings-budget")}
                className="text-left text-sm font-medium text-destructive underline underline-offset-4">
                {t("settings.monthlyBudget")} · {monthlyBudgetError}
              </button>
            ) : <p role="status" className="text-sm font-medium text-foreground">{t("settings.unsavedChanges")}</p>}
            <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={handleDiscardChanges}
                disabled={isSavingSettings}
              >
                {t("settings.discardChanges")}
              </Button>
              <Button
                type="button"
                className="relative bg-primary text-primary-foreground hover:bg-primary-glow"
                onClick={handleSaveChanges}
                disabled={isSavingSettings || Boolean(monthlyBudgetError)}
                aria-busy={isSavingSettings ? true : undefined}
              >
                <LoadingButtonContent loading={isSavingSettings} loadingLabel={t("common.saving")}>
                  {t("settings.saveChanges")}
                </LoadingButtonContent>
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
