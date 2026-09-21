const protocolAndDomainRE = /^(?:\w+:)?\/\/(\S+)$/;

const localhostDomainRE = /^localhost[:?\d]*(?:[^:?\d]\S*)?$/;
const nonLocalhostDomainRE = /^[^\s.]+\.\S{2,}$/;
const magnetSourceRE = /^magnet:\?\S+$/i;

export function isMagnetUrl(value: string): boolean {
  if (
    typeof value !== "string" ||
    value.length > 8192 ||
    !magnetSourceRE.test(value)
  ) {
    return false;
  }
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === "magnet:" &&
      Array.from(parsed.searchParams.entries()).some(
        ([name, exactTopic]) =>
          name.toLowerCase() === "xt" &&
          /^urn:(?:btih|btmh):[^\s&]+$/i.test(exactTopic),
      )
    );
  } catch {
    return false;
  }
}

export function isTorrentUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return (
      ["http:", "https:", "file:"].includes(parsed.protocol) &&
      parsed.pathname.toLowerCase().endsWith(".torrent")
    );
  } catch {
    return false;
  }
}

export function isDownloadSource(value: string): boolean {
  return isMagnetUrl(value) || /^(file|https?):\/\/.+/.test(value);
}

export function isM4sSource(value: string): boolean {
  try {
    const parsed = new URL(value);
    return (
      ["http:", "https:"].includes(parsed.protocol) &&
      parsed.pathname.toLowerCase().endsWith(".m4s")
    );
  } catch {
    return false;
  }
}

/** Local queue eligibility, not a claim that a URL contains a complete video. */
export function isNativeQueueSource(value: string, type: string): boolean {
  if (type === "torrent") return isMagnetUrl(value) || isTorrentUrl(value);
  try {
    const parsed = new URL(value);
    if (!["http:", "https:"].includes(parsed.protocol)) return false;
    const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
    const matchesHost = (domain: string) =>
      host === domain || host.endsWith(`.${domain}`);
    if (
      type === "bilibili" &&
      (matchesHost("bilibili.com") || host === "b23.tv")
    )
      return true;
    if (
      type === "youtube" &&
      (matchesHost("youtube.com") || host === "youtu.be")
    )
      return true;
    return /\.(?:mp4|m4s|m3u8|mpd|mp3|m4a|aac|wav|flac|webm|mkv)$/i.test(
      parsed.pathname,
    );
  } catch {
    return false;
  }
}

/**
 * Loosely validate a URL `string`.
 *
 * @param {String} string
 * @return {Boolean}
 */

export function isUrl(string: string) {
  if (typeof string !== "string") {
    return false;
  }

  const match = string.match(protocolAndDomainRE);
  if (!match) {
    return false;
  }

  const everythingAfterProtocol = match[1];
  if (!everythingAfterProtocol) {
    return false;
  }

  if (
    localhostDomainRE.test(everythingAfterProtocol) ||
    nonLocalhostDomainRE.test(everythingAfterProtocol)
  ) {
    return true;
  }

  return false;
}

/**
 * Determine whether a URL has been encoded
 * @param url URL string to check
 * @returns boolean Returns true if the URL is encoded, false otherwise
 */
export function isEncodedURL(url: string): boolean {
  // If the decoded URL differs from the original, the URL was encoded
  return decodeURIComponent(url) !== url;
}
