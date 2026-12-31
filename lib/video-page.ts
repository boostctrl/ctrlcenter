// Where videos are watched: a frame from one of these in a story is a video
// (lib/article.ts), and so is a story whose own address is a video's page on one.
export const VIDEO_HOSTS = /(?:^|\.)(?:youtube(?:-nocookie)?\.com|youtu\.be|vimeo\.com|dailymotion\.com|twitch\.tv)$/;

// A video's own page there, and not a channel, a blog or a shop on the same
// site: /watch?v=, /shorts/… and /live/… on YouTube, /123456 on Vimeo,
// /video/… and /videos/… on the others.
const PAGE = /^\/(?:(?:shorts|live|videos?)\/[\w-]+|(?:channels\/[\w-]+\/)?\d+)(?:\/|$)/;

// Known by the address alone: nothing is asked for to tell.
export function isVideoPage(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const { hostname, pathname, searchParams } = new URL(address);
  if (!VIDEO_HOSTS.test(hostname)) return false;
  return hostname === "youtu.be" ? pathname.length > 1 : (pathname === "/watch" && searchParams.has("v")) || PAGE.test(pathname);
}
