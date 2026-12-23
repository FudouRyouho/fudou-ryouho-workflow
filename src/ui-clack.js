/**
 * Each prompt leaves raw mode when it closes. On a Windows console, doing that
 * while stdin is still being read leaves a line read behind: after Esc, no key
 * arrives until Enter. `pause` stops the read one tick later, so the change of
 * mode waits for it. Raw mode asked for in the meantime cancels that change.
 */
export function stopReadingBeforeCooked(stdin) {
  const setRawMode = stdin.setRawMode?.bind(stdin);
  if (!setRawMode) return;
  let leaving = false;
  stdin.setRawMode = (on) => {
    leaving = !on;
    if (on) setRawMode(true);
    else {
      stdin.pause();
      process.nextTick(() => { if (leaving) setRawMode(false); });
    }
    return stdin;
  };
}

/**
 * The only file that touches @clack/prompts. It is loaded lazily, only when the menu opens.
 * Every prompt resolves to `null` when the user cancels (Esc / Ctrl+C).
 */
export async function createClackUi() {
  const p = await import('@clack/prompts');
  stopReadingBeforeCooked(process.stdin);
  const orNull = (value) => (p.isCancel(value) ? null : value);
  return {
    intro: (title) => p.intro(title),
    outro: (text) => p.outro(text),
    select: async (opts) => orNull(await p.select(opts)),
    multiselect: async (opts) => orNull(await p.multiselect(opts)),
    confirm: async (opts) => orNull(await p.confirm(opts)),
    text: async (opts) => orNull(await p.text(opts)),
    show: (title, text, isError) => (isError ? p.log.error(text) : p.note(text, title)),
  };
}
