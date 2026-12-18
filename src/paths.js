import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PACKAGE_JSON = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json');
export const MODULES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'modules');
