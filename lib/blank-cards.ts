import { isCalendarDate, isValidTimeZone } from "./datetime";
import type { WidgetInstance } from "./schema";

// Why a card with nothing in it yet isn't drawn, on a board or its ambient
// view, or null when it has something.
export function whyBlank(w: WidgetInstance): string | null {
  switch (w.type) {
    case "calendar":
      return w.url.trim() === "" ? "It has no calendar address yet." : null;
    case "feed":
      return w.urls.every((u) => u.trim() === "") ? "It has no feed address yet." : null;
    case "notes":
      return w.content.trim() === "" ? "The note is empty." : null;
    case "countdown":
      return w.items.some((i) => isCalendarDate(i.date)) ? null : "It has no dates yet.";
    case "worldClocks":
      return w.items.some((i) => isValidTimeZone(i.timeZone.trim())) ? null : "It has no time zones yet.";
    case "integration":
      return w.integration === "" ? "No integration is picked for it yet." : null;
    case "sensors":
      return w.entities.length === 0 ? "No sensors are picked for it yet." : null;
    case "api":
    case "embed":
      return w.url.trim() === "" ? "It has no address yet." : null;
    case "sky":
    case "systemStats":
      return w.parts.length === 0 ? "Nothing on it is switched on." : null;
    default:
      return null;
  }
}
