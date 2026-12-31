export const pages = [
  "home", "overview", "issues", "issue", "docs", "projects", "inbox", "labels",
  "workflows", "team", "chat", "autopilot", "settings",
] as const;

export type PageKey = typeof pages[number];
export type Route = { page: PageKey; params: Record<string, string> };

export function routeFrom(params: Record<string, string>): Route {
  if (params.page === "resume") return { page: "home", params: { resume: "1" } };
  const target = params.page === "automation" ? "autopilot" : params.page;
  const page = pages.find(value => value === target) ?? "home";
  const clean: Record<string, string> = {};
  for (const key of ["id", "agent", "project", "folderId", "sessionId", "agentId", "view", "filter", "tab", "create", "focus", "edit"]) {
    const value = params[key];
    if (typeof value === "string" && /^[\w-]{1,256}$/.test(value)) clean[key] = value;
  }
  if (page === "settings" && !["connection", "workspace", "account", "api", "apps", "runtime", "fields"].includes(clean.tab)) delete clean.tab;
  if (page === "team" && !["agents", "squads", "skills", "runtimes"].includes(clean.tab)) delete clean.tab;
  if (page === "issue" && !clean.id) return { page: "issues", params: {} };
  return { page, params: clean };
}

export function screenKey(scopeKey: string) {
  return "multica.lastScreen." + scopeKey;
}

export function locationFor(route: Route) {
  const { resume: _resume, create: _create, edit: _edit, focus: _focus, ...params } = route.params;
  return { page: route.page, ...params };
}
