import { useSyncExternalStore } from "react";
import { Cake, Cat, Contrast, Crown, Droplets, Gamepad2, Palette, Sparkles, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "@/components/ui/dropdown-menu";
import { useI18n } from "@/i18n/I18nProvider";

const styles = {
  pixel: ["theme.stylePixel", Gamepad2],
  flat: ["theme.styleFlat", Square],
  anime: ["theme.styleAnime", Sparkles],
  premium: ["theme.stylePremium", Crown],
  glass: ["theme.styleGlass", Droplets],
  meow: ["theme.styleMeow", Cat],
  naive: ["theme.styleNaive", Cake],
  ink: ["theme.styleInk", Contrast],
} as const;

type InterfaceStyle = keyof typeof styles;
const storageKey = "subnest_interface_style";
const styleChange = "subnest:interface-style";

function getInitialStyle(): InterfaceStyle {
  const value = document.documentElement.dataset["interfaceStyle"];
  return value && Object.hasOwn(styles, value) ? (value as InterfaceStyle) : "pixel";
}

function subscribe(listener: () => void) {
  window.addEventListener(styleChange, listener);
  return () => window.removeEventListener(styleChange, listener);
}

function selectStyle(next: string) {
  if (!Object.hasOwn(styles, next)) return;
  document.documentElement.dataset["interfaceStyle"] = next;
  try {
    localStorage.setItem(storageKey, next);
  } catch {
    // The current page still supports switching when storage is blocked.
  }
  window.dispatchEvent(new Event(styleChange));
}

export default function InterfaceStyleSelector({ menu = false }: { menu?: boolean }) {
  const { t } = useI18n();
  const style = useSyncExternalStore(subscribe, getInitialStyle, () => "pixel" as const);
  const options = Object.keys(styles) as InterfaceStyle[];

  if (menu) return (
    <>
      <DropdownMenuLabel className="flex items-center gap-2 text-xs text-muted-foreground"><Palette className="size-3.5" />{t("theme.style")}</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={style} onValueChange={selectStyle} className="interface-style-menu grid grid-cols-3 gap-1 p-1">
        {options.map((option) => {
          const [label, Icon] = styles[option];
          return (
            <DropdownMenuRadioItem key={option} value={option} onSelect={(event) => event.preventDefault()}
              className="interface-style-option min-h-12 flex-col justify-center gap-1 rounded-md border px-1 text-center text-xs data-[state=checked]:border-primary data-[state=checked]:bg-accent">
              <Icon data-style-icon={option} className="size-4" aria-hidden="true" />
              {t(label)}
            </DropdownMenuRadioItem>
          );
        })}
      </DropdownMenuRadioGroup>
    </>
  );

  return (
    <fieldset className="mb-5 grid min-w-0 gap-2">
      <legend className="mb-2 text-sm font-medium">{t("theme.style")}</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
        {options.map((option) => {
          const Icon = styles[option][1];
          return (
          <Button key={option} type="button" size="sm" className="h-auto min-h-11 gap-1 px-1 py-2 text-center whitespace-normal"
            variant={style === option ? "default" : "outline"} aria-pressed={style === option}
            onClick={() => selectStyle(option)}>
            <Icon data-style-icon={option} className="size-4" aria-hidden="true" />{t(styles[option][0])}
          </Button>
          );
        })}
      </div>
    </fieldset>
  );
}
