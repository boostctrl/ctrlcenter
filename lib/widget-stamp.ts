import type { WidgetInstance } from "./schema";
import { valueText } from "./same-value";
import { shortId } from "./short-id";

// What a widget is set to, in a few letters, as the admin's forms have it: an
// editor taking back a card it just made says what was in it, and one that's
// been set up since stays (#1490).
export const widgetStamp = (widget: WidgetInstance): string => shortId(valueText(widget));
