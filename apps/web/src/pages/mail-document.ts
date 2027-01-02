export function relativeMailTime(value: string | undefined, now: number, locale: string) {
  const stamp = Date.parse(value ?? "");
  if (!Number.isFinite(stamp)) return "";
  const minutes = Math.floor((now - stamp) / 60000);
  if (minutes < -1 || minutes >= 1440) {
    return new Date(stamp).toLocaleString(locale, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  }
  if (minutes <= 0) return locale.startsWith("zh") ? "刚刚" : "Just now";
  const formatter = new Intl.RelativeTimeFormat(locale);
  return minutes < 60 ? formatter.format(-minutes, "minute") : formatter.format(-Math.floor(minutes / 60), "hour");
}

export function mailDocument(html: string) {
  const document = new DOMParser().parseFromString(html, "text/html");
  document.querySelectorAll("script,iframe,object,embed,base,meta,link,form input,form button").forEach((node) => node.remove());
  for (const element of document.querySelectorAll("*")) {
    for (const attr of Array.from(element.attributes)) {
      if (/^on|^srcset$|^ping$/i.test(attr.name)) element.removeAttribute(attr.name);
    }
  }
  for (const anchor of document.querySelectorAll("a[href]")) {
    const href = anchor.getAttribute("href")?.trim() ?? "";
    if (!/^(https?:|mailto:)/i.test(href)) {
      anchor.removeAttribute("href");
      continue;
    }
    anchor.setAttribute("target", "_blank");
    anchor.setAttribute("rel", "noopener noreferrer");
  }
  // Keep the sender's media queries inside the sandbox, without importing head scripts or metadata.
  const styles = Array.from(document.head.querySelectorAll("style"), (style) => style.outerHTML).join("");
  // Only stretch desktop-sized containers. Small logo cells and button tables keep their widths.
  for (const node of document.querySelectorAll<HTMLElement>("table,td,th,div,section,center")) {
    const width = node.style.width || node.getAttribute("width") || "";
    if (/^\d+(?:\.\d+)?(?:px)?$/i.test(width) && Number.parseFloat(width) >= 280) {
      node.setAttribute("data-mail-wide", "");
    }
  }
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'">
  <style>
    html,body{margin:0;background:#fff;color:#111827}
    body{padding:20px;font:14px/1.65 Arial,sans-serif;overflow-wrap:anywhere;-webkit-text-size-adjust:100%}
    *,*:before,*:after{box-sizing:border-box}
    img,table{max-width:100%}img{height:auto}pre{white-space:pre-wrap}a[href]{cursor:pointer}
  </style>${styles}
  <style>
    @media(max-width:700px){
      body{padding:8px!important}
      body,table,td,th,div,section,p,pre,a,img,svg,center{min-width:0!important;max-width:100%!important;overflow-wrap:anywhere!important}
      table[data-mail-wide],table[width="100%"]{table-layout:fixed!important;width:100%!important}
      [data-mail-wide]:not(table){width:auto!important}
      td,th,a,p,div,span{white-space:normal!important}
      td[data-mail-wide],th[data-mail-wide]{padding-inline:min(4vw,16px)!important}
      img{height:auto!important;max-width:100%!important}
      pre{white-space:pre-wrap!important}
    }
  </style></head><body>${document.body.innerHTML}</body></html>`;
}
