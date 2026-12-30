// What the generated pages are made of, straight from the app: the Help's
// topics, the integrations' facts and config.yaml's schema. Loaded by generate.mjs through Vite, so
// the app's own TypeScript and "@/" imports work as they do in the app.
export { HELP_GROUPS, HELP_TOPICS } from "@/lib/help-topics";
export { TOPIC_BODIES } from "@/app/help/topics";
export { Part, helpAnchor } from "@/app/help/ui";
export { FULL_SERVICE_IDS, LITE_IDS, MONITOR_GROUPS, SERVICE_META } from "@/lib/services/ids";
export { LITE_CATALOG } from "@/lib/services/catalog";
export { DEFAULT_COUNT, figuresOf } from "@/components/monitor/figures";
export { MAX_FIGURES } from "@/lib/schema";
export { CONFIG_SCHEMA_URL, configJsonSchema } from "@/lib/config-json-schema";
export { MAX_INTEGRATIONS } from "@/lib/schema/integrations";
// The variable the form suggests for a secret, so the pages suggest the same.
export { envVariableExample } from "@/components/admin/integrations/integrationDraft";
