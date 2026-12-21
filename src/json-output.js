// The one shape every --json command answers with. `code` is the process exit
// code and `ok` is `code === 0`; a partial result keeps its data with ok false.
export const SCHEMA = 1;

export const jsonResult = (code, data) => JSON.stringify({ schema: SCHEMA, ok: code === 0, code, data });

export const jsonError = (message, code = 1) => JSON.stringify({ schema: SCHEMA, ok: false, code, error: message });
