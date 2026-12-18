import fs from 'node:fs';
import { PACKAGE_JSON } from './paths.js';

export const cliVersion = () => JSON.parse(fs.readFileSync(PACKAGE_JSON, 'utf8')).version;
