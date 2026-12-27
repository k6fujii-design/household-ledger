import type { RecurringFrequency, RecurringTicketInput } from "../types";

export const recurrenceOptions: { value: RecurringFrequency; label: string }[] = [
  { value: "monthly", label: "毎月" },
  { value: "month_end", label: "毎月末" },
  { value: "weekly", label: "毎週" },
  { value: "yearly", label: "毎年" }
];

export function todayInJapan(now = new Date()) {
  const formatter = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit"
  });
  return formatter.format(now);
}

export function formatRecurrence(rule: Pick<RecurringTicketInput, "date" | "frequency">) {
  const [, month, day] = rule.date.split("-").map(Number);
  switch (rule.frequency) {
    case "weekly":
      return `毎週 ${new Date(`${rule.date}T00:00:00Z`).toLocaleDateString("ja-JP", { weekday: "long", timeZone: "UTC" })}`;
    case "monthly":
      return `毎月 ${day}日`;
    case "month_end":
      return "毎月末";
    case "yearly":
      return `毎年 ${month}月${day}日`;
  }
}
