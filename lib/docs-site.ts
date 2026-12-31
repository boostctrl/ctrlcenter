// The documentation site (site/, #856), and the places in it the app links to.
// lib/docs.test.ts checks that each is there.
export const DOCS = "https://boostctrl.github.io/ctrlcenter/";

export const DOCS_PLACES = {
  configFile: `${DOCS}reference/config/`,
  environment: `${DOCS}reference/environment/`,
  reverseProxy: `${DOCS}start/reverse-proxy/`,
  splitDns: `${DOCS}start/troubleshooting/#every-app-is-down-at-once`,
  ping: `${DOCS}start/troubleshooting/#a-ping-check-is-down`,
  goingBack: `${DOCS}start/upgrading/#going-back`,
  upgradeTo3: `${DOCS}start/upgrading/#from-2x-to-30`,
  oldCopies: `${DOCS}reference/files/#go-back-to-an-old-copy`,
} as const;

// One page per service, made when the site is built (#860).
export const integrationDoc = (id: string) => `${DOCS}integrations/${id}/`;

// The project's issues, and its bug report form, with the version it asks
// for already filled in (#915).
export const ISSUES = "https://github.com/boostctrl/ctrlcenter/issues";
export const bugReportHref = (version: string) => `${ISSUES}/new?${new URLSearchParams({ template: "bug.yml", version })}`;
// And its form for something to add. For a service that isn't in the list
// (#1505), with its name as typed, and nothing else: what could be an address,
// a key or more than a name is left for them to write.
export const FEATURE_FORM = `${ISSUES}/new?template=feature.yml`;
const NAME = /^[\p{L}\p{N}][\p{L}\p{N} '’&+-]{1,39}$/u;
const KEY = /\p{L}\d+\p{L}+\d|\d{4}|[\p{L}\p{N}]{24}/u;
export const askForServiceHref = (typed: string) => {
  const name = typed.trim();
  return NAME.test(name) && !KEY.test(name) ? `${FEATURE_FORM}&${new URLSearchParams({ title: `Integration: ${name}` })}` : FEATURE_FORM;
};
