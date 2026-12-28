---
name: try-out
description: Try a new or changed feature before it's released, the way someone who has just read about it would. Use before pushing a feature (an entry under Added or Changed in the changelog), and for any that scripts/release-checks.mjs lists as not tried. A release doesn't go out with one untried.
---

# Try a feature out

Someone reads the release note, opens the app and uses the thing. This is
that person, before the release (#848). Tests check that a feature does what
its author meant. The try-out asks whether it's any good, in a home its author
didn't pick: 3.6.0's ambient view passed every test and showed a family an
empty box and no news (#847), because everyone who checked it used the board
it was designed for.

`node scripts/release-checks.mjs` lists the features waiting and what each
still needs. `scripts/release.sh` runs it and refuses to release until
nothing does.

## Steps

1. **Build, and start a populated instance** (as the persona-audit skill
   does), in the background:

   ```bash
   npm run build
   node .claude/skills/persona-audit/start.mjs populated "$SCRATCH/try/<issue>"
   ```

   A feature of the first run wants `fresh`. The populated one has every kind
   of widget, a **Kitchen** board for a wall tablet, an **Everything** board
   with one of each, a private **Server room** board with the admin's own
   notes and dates, and in `instance.json` under `sources` a calendar and a
   feed in five states: ordinary, empty, overfull, broken and slow.

2. **Give it to a separate agent**, with the prompt below and nothing more:
   the changelog entry word for word, and the instance. Not the issue, the
   diff, or what you think might be wrong. A larger feature gets an agent of
   its own; a few small ones can share one.

3. **Check what it says** in the instance, and open its pictures yourself.

4. **Fix what it found** before the feature is pushed or released. What's
   fine to ship with gets an issue labelled `follow-up`, and what it saw of
   anything else goes in the pool unless it blocks a person (CLAUDE.md,
   Issues). If what it found is that the feature
   isn't good enough, hold the feature: take it out of the release and move
   its issue to the next week's milestone.
   **A feature a person would call broken or pointless doesn't ship.**

5. **Leave the result** on the feature's issue (one the changelog entry
   names), as a comment that opens with the word **Tried**, which is what
   the release looks for:

   > **Tried** on `<commit>`: <what was tried, in a line or two>. Found: <each
   > thing, and the commit that fixed it or the issue it became, or
   > "nothing">.

   Only leave it once it's true. A feature changed much since it was tried
   is tried again. An issue added to an entry that was already tried is a
   change of its own: it needs a result on that issue, or the entry tried
   again after it was added (#961).

## The prompt

> You live in the home CtrlCenter runs at `<base>` (details in
> `<instance.json>`). You've just updated it, and this is in the release
> notes:
>
> > <the changelog entry, word for word>
>
> Use it. You know only that note, the app, its Help, `README.md` and the
> documentation in `site/src/content/docs/`. **Don't read any other file in
> the repository.** Drive the app with short Playwright
> scripts through `.claude/skills/persona-audit/browse.mjs` (its header shows
> how; `PERSONA_INSTANCE=<instance.json>`), and open the pictures it takes:
> most of what matters here is how it looks.
>
> Before you start, write down what someone reading that note would expect.
> Then try it:
>
> - **As it's meant**, following the note.
> - **On an ordinary home**: a board people already have, with everything
>   that's on it, not one set up for this. Does anything on it go missing,
>   end up empty, or stop making sense?
> - **Empty**: nothing to show yet, or a quiet week.
> - **Broken**: what it reads is down, wrong or slow. `sources` in
>   `instance.json` has addresses that fail, and that answer late.
> - **Overfull**: far more than it expects, and long names.
> - **One and many** of whatever it's made of.
> - **Where it will be used**: a phone, a desktop or a wall tablet, light and
>   dark, signed in and signed out, whichever the note implies. Press every
>   control with a mouse, and then with the keyboard.
>
> Leave out only what can't apply, and say why. For each, say whether it did
> what you expected, and note **everything** that looked off, however small:
> empty space, something cut off or covered, a word that isn't true, a thing
> you looked for and didn't find. Don't explain any of it away, and don't put
> any of it off.
>
> Then answer plainly: **would you be glad of this in your home, as it is
> today?** Yes, no, or only if something changes, and what.
>
> Don't fix or file anything. Return the report as your final answer.
