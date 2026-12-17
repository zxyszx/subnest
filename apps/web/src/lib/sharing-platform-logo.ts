import netflix from "@/assets/netflix.svg";
import spotify from "@/assets/spotify.svg";
import youtube from "@/assets/youtube.svg";

const logos = new Map([["netflix", netflix], ["spotify", spotify], ["youtube", youtube]]);

export function sharingPlatformLogo(platform: string, logo?: string | null) {
  return logo || logos.get(platform.toLowerCase());
}
