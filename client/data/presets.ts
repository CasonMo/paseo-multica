const TIMEZONE_LIST = [
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Asia/Singapore",
  "UTC",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Los_Angeles",
];

export function localTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function timezoneOptions(current?: string): string[] {
  return [...new Set([current?.trim(), localTimezone(), ...TIMEZONE_LIST].filter(Boolean) as string[])];
}

export const TIME_SLOTS = Array.from({ length: 48 }, (_, index) => {
  const hour = String(Math.floor(index / 2)).padStart(2, "0");
  return `${hour}:${index % 2 ? "30" : "00"}`;
});

export function timeOptions(current?: string): string[] {
  return [...new Set([current?.trim(), ...TIME_SLOTS].filter(Boolean) as string[])];
}

export const CRON_PRESETS = [
  { cron: "0 9 * * 1-5", label: "Cron.weekday9" },
  { cron: "0 9 * * *", label: "Cron.daily9" },
  { cron: "0 * * * *", label: "Cron.hourly" },
  { cron: "*/30 * * * *", label: "Cron.every30" },
  { cron: "0 9 * * 1", label: "Cron.monday9" },
] as const;

export function localDate(offsetDays = 0, base = new Date()): string {
  const date = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offsetDays);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export const CONCURRENCY_OPTIONS = ["1", "2", "3", "4", "5", "6", "8", "10", "12", "16", "20", "24", "32", "40", "50"];

export const COLOR_PRESETS = ["#3b82f6", "#8b5cf6", "#22c55e", "#f59e0b", "#ef4444", "#ec4899", "#14b8a6", "#64748b", "#a855f7", "#f97316"];
