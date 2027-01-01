type Mail = { from?: string; subject?: string; snippet?: string; bodyText?: string; bodyHtml?: string };

export function netflixLoginCode(mail: Mail): string | undefined {
  const sender = mail.from?.trim().match(/<([^<>]+)>$/)?.[1] ?? mail.from?.trim();
  if (!sender || !/^[^@\s<>]+@(?:[\w-]+\.)*netflix\.com$/i.test(sender)) return;
  const subject = (mail.subject ?? "").replace(/[-‑–]/g, " ");
  if (!/(?:sign[ -]?in|log[ -]?in) code|code to (?:sign|log) in|(?:登录|登入|登錄)(?:验证|驗證|代|密)?[码碼]|验证码|驗證碼|verification code/i.test(subject)) return;
  let text = mail.bodyText?.trim() || mail.snippet || "";
  if (!mail.bodyText?.trim() && mail.bodyHtml) {
    const template = document.createElement("template");
    template.innerHTML = mail.bodyHtml;
    template.content.querySelectorAll("script,style,noscript,head,[hidden]").forEach((node) => node.remove());
    template.content.querySelectorAll("br,div,p,td,tr,h1,h2").forEach((node) => { node.before(" "); node.after(" "); });
    text = template.content.textContent || text;
  }
  const content = subject + " " + text;
  if (/reset|password change|重[置設设]|忘记|忘記|同[户戶]|household/i.test(content)) return;
  const visible = content.replace(/https?:\/\/\S+|(?:©|copyright)\s*\d{4}/gi, " ");
  const matches = visible.match(/(?<![\w@./-])\d{4,6}(?![\w/-]|\.\d)/g) ?? [];
  const candidates = new Set(matches);
  return candidates.size === 1 ? matches[0] : undefined;
}
