/**
 * "Was this module started as the script?", for files that are both a library and a command.
 *
 * Both sides are resolved to real paths. Comparing the raw argument with the module URL is false when the script is
 * reached through a symbolic link, and the command then did nothing and still exited 0.
 *
 * The build gates (validate-content, check-links, privacy-audit) do not rely on this at all: each is a command file
 * that always runs, with its rules in a separate module.
 */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function isEntryPoint(moduleUrl, argument = process.argv[1]) {
  if (!argument) return false;
  try {
    return realpathSync(argument) === realpathSync(fileURLToPath(moduleUrl));
  } catch {
    return false;
  }
}
