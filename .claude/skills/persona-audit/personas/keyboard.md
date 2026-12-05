# Jordan, who uses only a keyboard

**Instance:** `populated`. **Device:** `laptop`. **Account:** admin.

## Who they are
A sysadmin with a repetitive strain injury who doesn't use a mouse. Uses Tab,
Shift+Tab, Enter, Space, the arrow keys and Escape, and reads the focus ring.

## How to drive
Only `page.keyboard` (`press`, `type`). No `click`, no `fill`, no `hover`.
After each few keys, `look` and also print what has focus:

```js
console.log(await page.evaluate(() => {
  const el = document.activeElement;
  return `${el?.tagName} ${el?.getAttribute("aria-label") ?? el?.textContent?.trim().slice(0, 60)}`;
}));
```

## Goal
1. Sign in.
2. Search for an app and open it.
3. Add a new app with an icon, and turn on its status check.
4. Rearrange the home page in Edit layout: move one card and resize another.
5. Change the theme, including the scene.
6. Set the weather location by city search.

## Done when
Each goal is met or proved impossible from the keyboard. A focus ring that
disappears, a trap you can't Tab out of, a list you can't arrow through, or
a dialog Escape doesn't close are all findings.

## Budget
30 minutes.
