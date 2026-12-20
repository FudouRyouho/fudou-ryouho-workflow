/**
 * The only file that touches @clack/prompts. It is loaded lazily, only when the menu opens.
 * Every prompt resolves to `null` when the user cancels (Esc / Ctrl+C).
 */
export async function createClackUi() {
  const p = await import('@clack/prompts');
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
