import type { Channel } from "@/contexts/ChannelContext";

export function channelHomePath(channel: Channel): string {
  return channel === "treasury" ? "/treasury" : "/";
}
