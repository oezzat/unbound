export const PREVIEW_COOKIE = "unbound-preview";
export const PREVIEW_SCENARIOS = ["sample", "empty", "error"] as const;
export type PreviewScenario = (typeof PREVIEW_SCENARIOS)[number];
