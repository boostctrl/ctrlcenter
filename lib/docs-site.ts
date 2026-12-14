// The documentation site (site/, #856), and the places in it the app links to.
// lib/docs.test.ts checks that each is there.
export const DOCS = "https://boostctrl.github.io/ctrlcenter/";

export const DOCS_PLACES = {
  configFile: `${DOCS}reference/config/`,
  environment: `${DOCS}reference/environment/`,
  reverseProxy: `${DOCS}start/reverse-proxy/`,
  splitDns: `${DOCS}start/troubleshooting/#every-app-is-down-at-once`,
  ping: `${DOCS}start/troubleshooting/#a-ping-check-is-down`,
  upgradeTo3: `${DOCS}start/upgrading/#from-2x-to-30`,
  oldCopies: `${DOCS}reference/files/#go-back-to-an-old-copy`,
} as const;
