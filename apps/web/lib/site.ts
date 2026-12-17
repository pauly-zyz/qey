/** Public site origin, used for canonical URLs, Open Graph, robots and the sitemap. */
export const SITE_URL = (process.env.NEXT_PUBLIC_QKEY_SITE_URL || "https://useqkey.xyz").replace(
  /\/+$/,
  "",
);
