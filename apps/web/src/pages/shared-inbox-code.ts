type Mail = { from?: string; subject?: string; snippet?: string; bodyText?: string; bodyHtml?: string };

export function netflixLoginCode(mail: Mail): string | undefined {
  const sender = mail.from?.trim().match(/<([^<>]+)>$/)?.[1] ?? mail.from?.trim();
  if (!sender || !/^[^@\s<>]+@(?:[\w-]+\.)*netflix\.com$/i.test(sender)) return;
  const subject = (mail.subject ?? "").replace(/[-‑–]/g, " ");
  if (!/(?:sign[ -]?in|log[ -]?in) code|code to (?:sign|log) in|(?:登录|登入|登錄)(?:验证|驗證|代)?[码碼]|验证码|驗證碼|verification code/i.test(subject)) return;
  let text = mail.bodyText?.trim() || mail.snippet || "";
  if (!mail.bodyText?.trim() && mail.bodyHtml) {
    const template = document.createElement("template");
    template.innerHTML = mail.bodyHtml;
    template.content.querySelectorAll("script,style,noscript,head,[hidden]").forEach((node) => node.remove());
    template.content.querySelectorAll("br,div,p,td,tr,h1,h2").forEach((node) => { node.before(" "); node.after(" "); });
    text = template.content.textContent || text;
  }
  if (/password|密码|密碼|reset|重[置設设]|忘记|忘記|同[户戶]|household/i.test(subject)) return;
  const content = subject + " " + text;
  const intent = content.replace(/(?:如非本人|若非本人|if you (?:did not|didn.t) request)[^。\n]*$/i, "");
  if (/reset|password change|重[置設设]|忘记|忘記|同[户戶]|household/i.test(intent)) return;
  const visible = content.replace(/https?:\/\/\S+|(?:©|copyright)\s*\d{4}/gi, " ");
  const normalized = visible.replace(/\s+/g, " ").trim();
  const matches = Array.from(normalized.matchAll(/(?<![\w@./-])\d{4,6}(?![\w/-]|\.\d)/g));
  const candidates = new Set(matches.map((match) => match[0]));
  if (candidates.size !== 1) return;
  const match = matches[0];
  if (!match) return;
  const code = match[0];
  const position = match.index;
  const before = normalized.slice(0, position).trimEnd();
  const after = normalized.slice(position + code.length).trimStart();
  if (/(?:code|验证码|驗證碼|代碼|代码|登录码|登入碼)(?: is|为|為|是)?[：:，,。.!\s]*$/i.test(before)
    || /(?:^|\s)(?:use|enter|输入|輸入)[:：\s]*$/i.test(before)
    || /^(?:is your (?:netflix )?(?:sign.in |login |verification )?code|为您的登录验证码)/i.test(after)) return code;
  return undefined;
}
