import fs from 'node:fs';
import path from 'node:path';
import { applyRows, skillRemovalRows, skillRows } from '../pinned/install.js';
import { htmlFolders } from './folders.js';

const MARK = '<!-- fudou-ryouho-workflow:html -->';
const SKILLS = ['html-skill'];

export function installHtml(options) {
  const skills = path.join(htmlFolders(options.dir).contents.current, 'skills');
  if (!fs.existsSync(skills)) throw new Error('There is no copy of html-skill to install. Run "fudou-ryouho-workflow html build" first.');
  return applyRows(skillRows(skills, SKILLS, MARK, options), options);
}

export const uninstallHtml = (options) => applyRows(skillRemovalRows(SKILLS, MARK, options), options);

export const htmlInstalled = (options) => skillRemovalRows(SKILLS, MARK, options).length > 0;
