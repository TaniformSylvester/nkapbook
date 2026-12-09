import { ANDROID_PACKAGE } from "./site";

/**
 * Digital Asset Links: tells Android that the NkapBook Play Store app may show this site full screen,
 * without a browser address bar. The signing fingerprints come from the environment
 * (ANDROID_SHA256_FINGERPRINTS, comma separated), so a new key needs no code change.
 */
export function assetLinks(env: string | undefined) {
  const fingerprints = (env ?? "")
    .split(/[,\s]+/)
    .map((f) => f.trim().toUpperCase())
    .filter((f) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(f));
  if (fingerprints.length === 0) return [];
  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: { namespace: "android_app", package_name: ANDROID_PACKAGE, sha256_cert_fingerprints: fingerprints },
    },
  ];
}
