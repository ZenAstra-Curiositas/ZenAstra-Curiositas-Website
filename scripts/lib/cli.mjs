/**
 * Argument handling shared by the build gates. Wrong arguments stop with exit code 2 and one clear line: a gate must
 * never carry on with a folder other than the one it was asked to check.
 */
import path from 'node:path';
import { parseArgs } from 'node:util';
import { REPO_ROOT, isDirectory } from './content-files.mjs';

const NEEDS_FOLDER = '--root needs a folder, for example: --root .';

export function parseCli(name, options = {}, argv = process.argv.slice(2)) {
  const fail = (message) => {
    console.error(`${name}: ${message}`);
    process.exit(2);
  };
  let values;
  try {
    ({ values } = parseArgs({ args: argv, options: { root: { type: 'string' }, ...options }, strict: true }));
  } catch (err) {
    const noFolder = err.code === 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE' && err.message.includes('--root');
    return fail(noFolder ? NEEDS_FOLDER : err.message.split('\n')[0]);
  }
  if (values.root === '') fail(NEEDS_FOLDER);
  const root = values.root === undefined ? REPO_ROOT : path.resolve(values.root);
  if (!isDirectory(root)) fail(`--root "${values.root}" is not a folder`);
  const missing = ['content', 'src/pages'].filter((dir) => !isDirectory(path.join(root, dir)));
  if (missing.length) fail(`"${root}" is not the website project folder (missing: ${missing.join(', ')})`);
  return { root, values };
}
