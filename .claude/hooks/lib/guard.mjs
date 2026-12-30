/**
 * Decision logic for the Claude Code safety hooks (guard-bash, guard-write).
 * Pure functions: unit-tested in tests/unit/claude-hooks.test.ts.
 *
 * IMPORTANT: this is a best-effort safety net, NOT a security boundary. A determined command can always be
 * obfuscated. The real boundaries are the deny/ask rules in .claude/settings.json, the Git hooks in .githooks/,
 * branch protection on GitHub, and the owner's approval of every external action.
 *
 * Decisions: "allow" (no opinion: normal permission flow continues), "ask" (the owner must confirm),
 * "deny" (blocked, with a reason Claude can act on). Matched secret values are never echoed.
 */
import { basename, isAbsolute, relative, resolve } from 'node:path';
import { checkPath, checkRepository, isProtectedBranch, scanText } from '../../../scripts/lib/patterns.mjs';

const RANK = { allow: 0, ask: 1, deny: 2 };
export const ALLOW = Object.freeze({ decision: 'allow', reason: '' });
const deny = (reason) => ({ decision: 'deny', reason });
const ask = (reason) => ({ decision: 'ask', reason });
const worst = (a, b) => (RANK[b.decision] > RANK[a.decision] ? b : a);

/* ------------------------------------------------------------------ shell parsing */

/** Remove here-document bodies (commit messages, generated files) so their prose is not parsed as commands. */
export function stripHeredocs(cmd) {
  const out = [];
  let end = null;
  let dash = false;
  for (const line of String(cmd).split('\n')) {
    if (end !== null) {
      if ((dash ? line.replace(/^\t+/, '') : line) === end) end = null;
      continue;
    }
    out.push(line);
    const m = /(?<!<)<<(?!<)(-?)\s*(?:'([^']+)'|"([^"]+)"|([A-Za-z_][A-Za-z0-9_]*))/.exec(line);
    if (m) {
      dash = m[1] === '-';
      end = m[2] ?? m[3] ?? m[4];
    }
  }
  return out.join('\n');
}

/** Split into command segments of tokens, honouring quotes. Separators: ; & | newline ( ) ` . Redirections are tokens. */
export function tokenize(cmd) {
  const segs = [];
  let toks = [];
  let cur = '';
  let has = false;
  let q = null;
  const endTok = () => {
    if (has) toks.push(cur);
    cur = '';
    has = false;
  };
  const endSeg = () => {
    endTok();
    if (toks.length) segs.push(toks);
    toks = [];
  };
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (q) {
      if (c === q) q = null;
      else if (q === '"' && c === '\\' && i + 1 < cmd.length) cur += cmd[++i];
      else cur += c;
      continue;
    }
    if (c === '\\' && i + 1 < cmd.length) {
      cur += cmd[++i];
      has = true;
    } else if (c === "'" || c === '"') {
      q = c;
      has = true;
    } else if (c === '#' && !has) {
      while (i < cmd.length && cmd[i] !== '\n') i++;
      i--;
    } else if (c === '\n' || c === ';' || c === '&' || c === '|' || c === '(' || c === ')' || c === '`') {
      endSeg();
    } else if (c === '>' || c === '<') {
      endTok();
      toks.push(c);
    } else if (/\s/.test(c)) {
      endTok();
    } else {
      cur += c;
      has = true;
    }
  }
  endSeg();
  return segs;
}

/** Contents of $(...) and `...` that the shell would execute (not those inside single quotes). */
export function extractSubstitutions(text) {
  const out = [];
  let q = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q === "'") {
      if (c === "'") q = null;
      continue;
    }
    if (c === '\\') {
      i++;
    } else if (c === "'" && q === null) {
      q = "'";
    } else if (c === '"') {
      q = q === '"' ? null : '"';
    } else if (c === '$' && text[i + 1] === '(') {
      let depth = 1;
      let j = i + 2;
      for (; j < text.length && depth > 0; j++) {
        if (text[j] === '(') depth++;
        else if (text[j] === ')') depth--;
      }
      out.push(text.slice(i + 2, j - 1));
      i = j - 1;
    } else if (c === '`') {
      const j = text.indexOf('`', i + 1);
      if (j > i) {
        out.push(text.slice(i + 1, j));
        i = j;
      }
    }
  }
  return out;
}

const WRAPPERS = new Set(['command', 'builtin', 'exec', 'nohup', 'time', 'nice', 'stdbuf', 'setsid']);
function normalize(tokens) {
  const t = tokens.slice();
  for (;;) {
    if (!t.length) break;
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t[0])) t.shift();
    else if (WRAPPERS.has(t[0])) {
      t.shift();
      while (t[0]?.startsWith('-')) t.shift();
    } else if (t[0] === 'env' && t.length > 1) {
      t.shift();
      while (t[0] && (t[0].startsWith('-') || /^[A-Za-z_]\w*=/.test(t[0]))) t.shift();
    } else if (t[0] === 'timeout') {
      t.shift();
      while (t[0]?.startsWith('-')) t.shift();
      t.shift();
    } else break;
  }
  return t;
}

const hasLong = (args, name) => args.some((a) => a === name || a.startsWith(`${name}=`));
const hasShort = (args, ch) => args.some((a) => /^-[A-Za-z]+$/.test(a) && a.includes(ch));
const positional = (args) => args.filter((a) => !a.startsWith('-'));

/* ------------------------------------------------------------------ rules: Git */

const NO_VERIFY = '--no-verify would bypass the Git hooks that scan for secrets and protect branches.';

function gitParts(args) {
  let i = 0;
  while (i < args.length && args[i].startsWith('-')) {
    i += ['-C', '-c', '--git-dir', '--work-tree', '--namespace'].includes(args[i]) ? 2 : 1;
  }
  return { sub: args[i] ?? '', rest: args.slice(i + 1) };
}

function evalPush(rest, branch) {
  if (hasLong(rest, '--dry-run') || hasShort(rest, 'n')) return ALLOW;
  if (
    hasLong(rest, '--force') ||
    hasLong(rest, '--force-with-lease') ||
    hasLong(rest, '--force-if-includes') ||
    hasShort(rest, 'f')
  )
    return deny('Force-pushes are never allowed from here: they can destroy published history.');
  if (hasLong(rest, '--mirror') || hasLong(rest, '--delete') || hasShort(rest, 'd'))
    return deny('Mirror and delete pushes can remove remote branches and are never allowed from here.');
  if (hasLong(rest, '--no-verify')) return deny(NO_VERIFY);
  if (hasLong(rest, '--all')) return deny('Pushing all branches would include protected branches.');
  const refspecs = positional(rest).slice(1); // first positional is the remote
  for (const spec of refspecs) {
    if (spec.startsWith('+')) return deny('A refspec starting with "+" is a force-push.');
    if (spec.startsWith(':')) return deny('An empty source deletes the remote branch.');
    const [src, dst] = spec.includes(':') ? spec.split(':') : [spec, spec];
    const target = dst === 'HEAD' || (!spec.includes(':') && src === 'HEAD') ? branch : dst;
    if (isProtectedBranch(target) || isProtectedBranch(src))
      return deny(
        `"${target || src}" is a protected branch: changes reach it only through a reviewed pull request opened by the owner.`,
      );
  }
  if (!refspecs.length && isProtectedBranch(branch))
    return deny(`The current branch "${branch}" is protected: switch to development.`);
  return ask(
    'Pushing sends work to GitHub, an external action that needs the owner’s approval. Report success only after the remote confirms it.',
  );
}

function evalGit(args, ctx) {
  const { sub, rest } = gitParts(args);
  const branch = ctx.branch ?? '';
  switch (sub) {
    case 'push':
      return evalPush(rest, branch);
    case 'commit':
      if (hasLong(rest, '--no-verify') || hasShort(rest, 'n')) return deny(NO_VERIFY);
      if (isProtectedBranch(branch))
        return deny(`Commits on the protected branch "${branch}" are not allowed: work on development.`);
      return ALLOW;
    case 'merge':
    case 'cherry-pick':
    case 'revert':
    case 'am':
      return isProtectedBranch(branch)
        ? deny(`Changing the protected branch "${branch}" locally is not allowed.`)
        : ALLOW;
    case 'rebase':
      return isProtectedBranch(branch)
        ? deny(`Rebasing the protected branch "${branch}" is not allowed.`)
        : ask('Rebasing rewrites commit history: confirm with the owner.');
    case 'reset':
      return hasLong(rest, '--hard') || hasLong(rest, '--merge')
        ? deny(
            'git reset --hard/--merge discards work. Destructive Git operations need the owner’s explicit authorisation.',
          )
        : ALLOW;
    case 'clean':
      return hasLong(rest, '--dry-run') || hasShort(rest, 'n')
        ? ALLOW
        : deny(
            'git clean deletes untracked files (including private drafts). Not allowed without the owner’s explicit authorisation.',
          );
    case 'checkout':
      return rest.includes('--') ||
        rest.includes('.') ||
        hasLong(rest, '--force') ||
        hasShort(rest, 'f') ||
        hasLong(rest, '--ours') ||
        hasLong(rest, '--theirs')
        ? ask('This discards uncommitted changes: confirm with the owner.')
        : ALLOW;
    case 'switch':
      return hasLong(rest, '--discard-changes') || hasLong(rest, '--force') || hasShort(rest, 'f')
        ? ask('This discards uncommitted changes: confirm with the owner.')
        : ALLOW;
    case 'restore':
      return hasLong(rest, '--staged') && !hasLong(rest, '--worktree')
        ? ALLOW
        : ask('git restore overwrites working-tree files: confirm with the owner.');
    case 'stash': {
      const verb = positional(rest)[0];
      return verb === 'drop' || verb === 'clear' ? ask('Dropping stashed work cannot be undone.') : ALLOW;
    }
    case 'branch':
      return hasLong(rest, '--delete') ||
        hasLong(rest, '--force') ||
        hasShort(rest, 'd') ||
        hasShort(rest, 'D') ||
        hasShort(rest, 'f')
        ? ask('Deleting or force-moving a branch can lose work.')
        : ALLOW;
    case 'tag':
      return hasLong(rest, '--delete') || hasShort(rest, 'd') ? ask('Deleting a tag needs confirmation.') : ALLOW;
    case 'add': {
      if (hasLong(rest, '--force') || hasShort(rest, 'f'))
        return deny('git add --force can stage git-ignored files (private drafts, secrets) and publish them.');
      const bad = positional(rest).find((a) => checkPath(a).length > 0 || checkRepository(a).length > 0);
      return bad ? deny(`"${bad}" is a protected path (secrets or private data) and must never be staged.`) : ALLOW;
    }
    case 'config': {
      const reading = rest.some((a) =>
        ['--get', '--get-all', '--get-regexp', '--list', '-l', '--show-origin', '--show-scope'].includes(a),
      );
      const text = rest.join(' ');
      if (reading)
        return /credential|extraheader|token|password/i.test(text)
          ? deny('Reading credential settings is not allowed.')
          : ALLOW;
      const key = positional(rest)[0] ?? '';
      if (/hookspath|credential|extraheader|sshcommand|fsmonitor|^alias\.|^url\.|^include|safe\.directory/i.test(key))
        return deny(
          'Changing this Git setting could bypass the project safeguards or run arbitrary code. Use `npm install` (prepare script) for the hooks path.',
        );
      return rest.includes('--global') || rest.includes('--system')
        ? ask('Global Git settings affect every repository.')
        : ALLOW;
    }
    case 'remote':
      return ['add', 'set-url', 'rename', 'remove', 'rm', 'set-head', 'prune'].includes(positional(rest)[0] ?? '')
        ? ask('Changing remotes can redirect pushes: confirm with the owner.')
        : ALLOW;
    case 'filter-branch':
    case 'filter-repo':
    case 'replace':
    case 'fast-import':
    case 'prune':
    case 'credential':
    case 'credential-store':
    case 'credential-cache':
      return deny(`git ${sub} rewrites history or touches credentials: never allowed from here.`);
    case 'reflog':
      return ['expire', 'delete'].includes(positional(rest)[0] ?? '')
        ? deny('Expiring the reflog destroys recovery points.')
        : ALLOW;
    case 'gc':
      return rest.some((a) => a.startsWith('--prune')) ? deny('Pruning objects destroys recovery points.') : ALLOW;
    case 'update-ref':
      return hasShort(rest, 'd') ? deny('Deleting refs directly is not allowed.') : ALLOW;
    case 'submodule':
      return positional(rest)[0] === 'add' ? ask('Adding a submodule pulls in third-party code.') : ALLOW;
    default:
      return ALLOW;
  }
}

/* ------------------------------------------------------------------ rules: GitHub CLI, npm, Cloudflare */

function evalGh(args) {
  const [a = '', b = ''] = positional(args);
  const key = `${a} ${b}`.trim();
  if (/^(pr merge|repo delete|repo archive|release delete|auth token)$/.test(key) || args.includes('--show-token'))
    return deny(`"gh ${key}" is never allowed from here (merging, deleting and reading tokens are owner actions).`);
  if (a === 'api') {
    const mi = args.findIndex((x) => x === '-X' || x === '--method');
    const method = (mi >= 0 ? (args[mi + 1] ?? 'GET') : 'GET').toUpperCase();
    const writes = args.some((x) => ['-f', '-F', '--field', '--raw-field', '--input'].includes(x));
    return method === 'GET' && !writes
      ? ALLOW
      : ask('This GitHub API call changes remote state: needs the owner’s approval.');
  }
  if (
    /^(pr|issue|run|repo|release|workflow|label|search) (view|list|status|checks|diff)$/.test(key) ||
    key === 'auth status'
  )
    return ALLOW;
  return ask('GitHub CLI actions change remote state or use credentials: needs the owner’s approval.');
}

const NPM_DENY = new Set([
  'publish',
  'unpublish',
  'deprecate',
  'token',
  'login',
  'adduser',
  'owner',
  'access',
  'dist-tag',
  'team',
  'org',
]);
const NPM_ADD = new Set([
  'install',
  'i',
  'add',
  'update',
  'up',
  'upgrade',
  'uninstall',
  'remove',
  'rm',
  'un',
  'link',
  'ln',
  'dedupe',
]);
function evalNpm(args) {
  const sub = positional(args)[0] ?? '';
  const rest = args.slice(args.indexOf(sub) + 1);
  if (NPM_DENY.has(sub)) return deny(`npm ${sub} publishes or changes credentials: never allowed from here.`);
  if (sub === 'config' && ['list', 'ls', 'get'].includes(positional(rest)[0] ?? ''))
    return deny('npm config output can include registry tokens.');
  if (sub === 'audit' && positional(rest)[0] === 'fix')
    return ask('npm audit fix changes dependencies: confirm with the owner.');
  if (sub === 'version') return ask('npm version creates commits and tags.');
  if (NPM_ADD.has(sub) && (positional(rest).length > 0 || hasShort(args, 'g') || hasLong(args, '--global')))
    return ask('New or changed dependencies need a written technical justification and the owner’s approval.');
  return ALLOW;
}

const NPX_LOCAL_TOOLS = new Set(['vitest', 'playwright', 'eslint', 'prettier', 'astro', 'tsc', 'lighthouse']);
function evalNpx(args) {
  const first = positional(args)[0];
  // -p / --package are npx options only when they come before the tool name (`npx tsc -p x` is tsc's own flag).
  const own = first ? args.slice(0, args.indexOf(first)) : args;
  if (hasLong(own, '--package') || hasShort(own, 'p'))
    return ask('npx --package downloads packages that are not project dependencies.');
  if (!first) return ALLOW;
  const name = first.replace(/(?<=.)@[^/]*$/, '');
  if (name === 'wrangler') return evalWrangler(args.slice(args.indexOf(first) + 1));
  return NPX_LOCAL_TOOLS.has(name)
    ? ALLOW
    : ask(`npx ${name} is not a project tool: it may download and run new code.`);
}

function evalWrangler(args) {
  const sub = positional(args)[0] ?? '';
  if (
    ['dev', 'types', 'whoami', 'docs', 'version'].includes(sub) ||
    args.includes('--help') ||
    args.includes('--version')
  )
    return ALLOW;
  return ask('Cloudflare changes (deploys, secrets, data) are external actions that need the owner’s approval.');
}

/* ------------------------------------------------------------------ rules: files, secrets, destructive commands */

const SECRET_NAME = '[A-Za-z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|PRIVATE_?KEY|CREDENTIAL)[A-Za-z0-9_]*';
const SECRET_VAR_READ = new RegExp(
  `\\$\\{?${SECRET_NAME}\\}?|process\\.env\\.${SECRET_NAME}|process\\.env\\[['"]${SECRET_NAME}|os\\.environ(?:\\.get)?\\W+['"]${SECRET_NAME}`,
  'i',
);
const HOME_SECRET =
  /(?:^|\/)(?:\.ssh|\.aws|\.gnupg|\.kube)(?:\/|$)|(?:^|\/)\.config\/gh(?:\/|$)|(?:^|\/)\.git-credentials$|(?:^|\/)\.docker\/config\.json$|^\/proc\/[^/]+\/environ$/;
const NOT_SECRET_PATH_IDS = new Set(['source-map', 'database-file']);

/** "deny", "ask" or null for a path an arbitrary command is about to read or write. */
function pathVerdict(p) {
  const norm = String(p).replace(/\\/g, '/');
  if (HOME_SECRET.test(norm)) return deny(`"${p}" holds credentials and must not be read or written by commands.`);
  // Inside the project (a relative path), a PDF outside the published folders is an original to be left alone.
  const local = /^[/~]/.test(norm) ? [] : checkRepository(norm.replace(/^\.\//, ''));
  const hits = [...checkPath(norm), ...local].filter((f) => !NOT_SECRET_PATH_IDS.has(f.id));
  if (!hits.length) return null;
  return hits.some((h) => h.id === 'private-seed')
    ? ask('private-seed/ holds private member drafts: only open it when the owner has asked for that.')
    : deny(`"${p}" is a protected path (${hits[0].message}).`);
}

const PATH_NEUTRAL = new Set([
  'ls',
  'stat',
  'test',
  '[',
  '[[',
  'rm',
  'mkdir',
  'rmdir',
  'pwd',
  'cd',
  'which',
  'type',
  'realpath',
  'dirname',
  'basename',
  'readlink',
  'echo',
  'printf',
  'git',
]);
const PATTERN_FIRST = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag', 'sed', 'awk', 'gawk', 'perl']);
const candidates = (arg) =>
  [arg, arg.replace(/^@/, ''), arg.includes('=') ? arg.slice(arg.indexOf('=') + 1).replace(/^@/, '') : ''].filter(
    Boolean,
  );

function evalFiles(prog, args, toks) {
  let r = ALLOW;
  for (let i = 0; i < toks.length - 1; i++) {
    if (toks[i] === '>' || toks[i] === '<') {
      const v = pathVerdict(toks[i + 1]);
      if (v) r = worst(r, v);
    }
  }
  if (PATH_NEUTRAL.has(prog)) return r;
  let operands = args.filter((a) => a !== '>' && a !== '<');
  if (PATTERN_FIRST.has(prog))
    operands = operands
      .filter((a) => !a.startsWith('-'))
      .slice(1)
      .concat(operands.filter((a) => a.startsWith('--') && a.includes('=')));
  for (const a of operands)
    for (const c of candidates(a)) {
      const v = pathVerdict(c);
      if (v) r = worst(r, v);
    }
  return r;
}

const DANGEROUS_RM =
  /^(?:\/|\/\*|~|~\/|~\/\*|\$HOME|\$\{HOME\}|\.|\.\/|\.\.|\.\.\/|\*|\.\/\*|\/home|\/home\/[^/]+|\/root|\/tmp|\/usr|\/etc|\/var|\/opt|\/mnt)\/?$/;
function evalDestructive(prog, args) {
  switch (prog) {
    case 'rm': {
      const recursive = args.some((a) => /^-[A-Za-z]*[rR]/.test(a) || a === '--recursive');
      const targets = positional(args);
      if (targets.some((t) => /(^|\/)private-seed(\/|$)/.test(t)))
        return ask('Deleting private-seed/ destroys the only copy of private drafts.');
      if (recursive && targets.some((t) => DANGEROUS_RM.test(t) || /(^|\/)\.git\/?$/.test(t)))
        return deny('Recursive deletion of this location (home, root, the project root or .git) is never allowed.');
      return ALLOW;
    }
    case 'pkill':
    case 'killall':
    case 'skill':
      return deny('Stop only programs you started, by process id (kill <pid>).');
    case 'kill': {
      const pids = positional(args);
      return pids.length && pids.every((p) => /^\d+$/.test(p) && Number(p) > 1)
        ? ALLOW
        : deny('Stop only programs you started, by an explicit process id.');
    }
    case 'xargs':
      return args.includes('kill') ? deny('Do not kill processes in bulk: stop only your own by explicit PID.') : ALLOW;
    case 'fuser':
      return hasShort(args, 'k') ? deny('Do not kill processes by file or port.') : ALLOW;
    case 'chmod':
      return args.includes('-R') && args.some((a) => /^(?:0?777|a\+rwx)$/.test(a))
        ? deny('Recursive world-writable permissions are not allowed.')
        : ALLOW;
    case 'dd':
    case 'mkfs':
    case 'shred':
      return deny(`${prog} can destroy data and is not allowed.`);
    case 'nc':
    case 'ncat':
    case 'netcat':
    case 'socat':
    case 'telnet':
      return deny('Raw network tools can exfiltrate data and are not allowed.');
    case 'curl':
    case 'wget':
      return args.some(
        (a) =>
          /^(?:-d|--data(?:-[a-z]+)?|-F|--form|-T|--upload-file|--post-file)$/.test(a) ||
          /^(?:--data(?:-[a-z]+)?|--form|--upload-file)=/.test(a),
      )
        ? ask('This sends data to a remote host: needs the owner’s approval.')
        : ALLOW;
    case 'env':
      return args.length === 0 ? deny('Printing the environment can expose secrets.') : ALLOW;
    case 'printenv':
      return !args.length || args.some((a) => new RegExp(SECRET_NAME, 'i').test(a))
        ? deny('Printing the environment can expose secrets.')
        : ALLOW;
    case 'set':
      return args.length === 0 ? deny('Printing shell variables can expose secrets.') : ALLOW;
    case 'export':
    case 'declare':
    case 'typeset':
      return args.some((a) => a === '-p' || a === '-x' || a === '-px') && positional(args).length === 0
        ? deny('Listing exported variables can expose secrets.')
        : ALLOW;
    case 'compgen':
      return hasShort(args, 'e') ? deny('Listing environment variables can expose secrets.') : ALLOW;
    default:
      return ALLOW;
  }
}

/* ------------------------------------------------------------------ public API: Bash */

function evalWholeText(text) {
  if (
    /\b(?:curl|wget)\b[^\n;&]*\|\s*(?:sudo\s+)?(?:ba|z|da|k)?sh\b|\b(?:curl|wget)\b[^\n;&]*\|\s*(?:python3?|node|perl|ruby)\b/.test(
      text,
    )
  )
    return deny('Piping a download into a shell or interpreter runs unreviewed code.');
  if (SECRET_VAR_READ.test(text))
    return deny(
      'This command reads a secret-named environment variable. Credentials must never be printed or handled in commands.',
    );
  return ALLOW;
}

function evalSegment(raw, ctx, depth) {
  const toks = normalize(raw);
  if (!toks.length) return ALLOW;
  const prog = basename(toks[0]);
  const args = toks.slice(1);
  let r = ALLOW;
  if (['sudo', 'doas', 'su'].includes(prog)) return deny('Privilege escalation is not allowed.');
  if (['bash', 'sh', 'zsh', 'dash', 'ksh'].includes(prog)) {
    const i = args.findIndex((a) => /^-[A-Za-z]*c[A-Za-z]*$/.test(a));
    if (i >= 0 && args[i + 1]) r = worst(r, evaluateBash(args[i + 1], ctx, depth + 1));
  }
  if (prog === 'eval') r = worst(r, evaluateBash(args.join(' '), ctx, depth + 1));
  if (prog === 'xargs') {
    const valueFlags = new Set(['-I', '-n', '-P', '-d', '-s', '-L', '-E', '-a']);
    let i = 0;
    while (i < args.length && args[i].startsWith('-')) i += valueFlags.has(args[i]) ? 2 : 1;
    if (i < args.length) r = worst(r, evalSegment(args.slice(i), ctx, depth + 1));
  }
  switch (prog) {
    case 'git':
      r = worst(r, evalGit(args, ctx));
      break;
    case 'gh':
      r = worst(r, evalGh(args));
      break;
    case 'npm':
    case 'pnpm':
    case 'yarn':
      r = worst(r, evalNpm(args));
      break;
    case 'npx':
    case 'pnpx':
    case 'bunx':
      r = worst(r, evalNpx(args));
      break;
    case 'wrangler':
    case 'cf':
      r = worst(r, evalWrangler(args));
      break;
    default:
  }
  r = worst(r, evalFiles(prog, args, toks));
  r = worst(r, evalDestructive(prog, args));
  return r;
}

/**
 * Evaluate a Bash command line. `ctx.branch` is the current Git branch (looked up by the hook, injected in tests).
 * Returns the most severe decision found in any part of the command.
 */
export function evaluateBash(command, ctx = {}, depth = 0) {
  if (typeof command !== 'string' || !command.trim()) return ALLOW;
  if (depth > 3) return ask('This command is nested too deeply to analyse safely.');
  const text = stripHeredocs(command);
  let result = evalWholeText(text);
  for (const inner of extractSubstitutions(text)) result = worst(result, evaluateBash(inner, ctx, depth + 1));
  for (const toks of tokenize(text)) result = worst(result, evalSegment(toks, ctx, depth));
  return result;
}

/* ------------------------------------------------------------------ public API: Edit / Write */

/** Files that define the safeguards themselves: changes are allowed only with the owner's explicit confirmation. */
const GUARDRAIL_FILES = [
  /^\.claude\/(?:settings\.json|hooks\/)/,
  /^\.githooks\//,
  /^\.github\/(?:workflows\/|dependabot\.yml)/,
  /^scripts\/(?:lib\/patterns|git-guard|setup-git-hooks)\.mjs$/,
  /^\.gitignore$/,
];

/**
 * Evaluate a file write. `content` is the full new file (Write) or the inserted text (Edit/MultiEdit).
 * Secrets and personal data are blocked using the same rules as the Git hooks (scripts/lib/patterns.mjs).
 */
export function evaluateWrite({ filePath, projectDir, content = '' }) {
  const abs = resolve(String(filePath ?? ''));
  const root = resolve(projectDir || process.cwd());
  const rel = relative(root, abs).replace(/\\/g, '/');
  const outside = rel.startsWith('..') || isAbsolute(rel);

  const pv = pathVerdict(outside ? abs : rel);
  if (pv) return pv;
  if (outside) return ALLOW; // scratch files outside the repository are not published

  if (GUARDRAIL_FILES.some((re) => re.test(rel)))
    return ask(
      `"${rel}" defines the project safeguards (permissions, hooks, CI or ignore rules): confirm this change with the owner.`,
    );

  const findings = scanText(String(content), { path: rel });
  const blocking = findings.filter((f) => f.severity === 'block');
  const describe = (list) =>
    list
      .slice(0, 5)
      .map((f) => `${f.message} [${f.id}, line ${f.line}]`)
      .join('; ');
  if (blocking.length)
    return deny(
      `Refusing to write ${rel}: ${describe(blocking)}. Secrets and personal data must never enter the repository. Reword generic mentions (for example "personal data").`,
    );
  const review = findings.filter((f) => f.severity !== 'block');
  if (review.length)
    return ask(`${rel} contains: ${describe(review)}. Only owner-approved public addresses may be published.`);
  return ALLOW;
}
