import netflix from "@/assets/netflix.svg";
import spotify from "@/assets/spotify.svg";
import youtube from "@/assets/youtube.svg";

const logos = new Map([
  ["netflix", netflix],
  ["奈飞", netflix],
  ["网飞", netflix],
  ["spotify", spotify],
  ["youtube", youtube],
  ["youtubepremium", youtube],
]);

const brands = new Map([
  ["openai", ["openai", "chatgpt", "chatgptplus", "chatgptpro", "chatgptteam"]],
  ["primevideo", ["primevideo", "amazonprimevideo", "amazonprime", "亚马逊流媒体"]],
  ["hbo", ["hbo"]],
  ["hbomax", ["hbomax"]],
  ["max", ["max"]],
  ["appletv", ["appletv", "appletvplus"]],
  ["applemusic", ["applemusic"]],
  ["claude", ["claude", "claudepro"]],
  ["googlegemini", ["gemini", "googlegemini"]],
  ["plex", ["plex"]],
  ["paramountplus", ["paramountplus", "paramount"]],
  ["crunchyroll", ["crunchyroll"]],
]);
for (const [brand, names] of brands) {
  for (const name of names) logos.set(name, `/icons/platforms/${brand}.svg`);
}

export function sharingPlatformLogo(platform: string, logo?: string | null) {
  const key = platform
    .toLowerCase()
    .replace(/#\d+\s*$/, "")
    .replace(/[\s._+-]+/g, "");
  return logo || logos.get(key);
}
