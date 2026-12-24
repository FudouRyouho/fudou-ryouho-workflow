/** The value that follows the option at `i`. Something that starts with "--" is the next option, not a value. */
export function optionValue(args, i) {
  const value = args[i + 1];
  if (!value || value.startsWith('--')) throw new Error(`"${args[i]}" needs a value.`);
  return value;
}
