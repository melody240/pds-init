import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  AGENT_CONTEXT_FILES,
  PRINCIPLE_FILES,
  type PrincipleKind,
  type RepoScan,
  type SecuritySignalKey,
  type SecuritySignalSummary,
} from './types.js';

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.astro',
  'target',
  'vendor',
  '__pycache__',
  '.venv',
  'venv',
  'coverage',
  '.turbo',
  '.cache',
  'Pods',
  '.gradle',
]);

const EXT_TO_LANGUAGE: Record<string, string> = {
  '.ts': 'TypeScript',
  '.tsx': 'TypeScript',
  '.mts': 'TypeScript',
  '.cts': 'TypeScript',
  '.js': 'JavaScript',
  '.jsx': 'JavaScript',
  '.mjs': 'JavaScript',
  '.cjs': 'JavaScript',
  '.py': 'Python',
  '.rs': 'Rust',
  '.go': 'Go',
  '.java': 'Java',
  '.kt': 'Kotlin',
  '.swift': 'Swift',
  '.rb': 'Ruby',
  '.php': 'PHP',
  '.cs': 'C#',
  '.cpp': 'C++',
  '.c': 'C',
  '.vue': 'Vue',
  '.svelte': 'Svelte',
  '.astro': 'Astro',
  '.sql': 'SQL',
  '.sh': 'Shell',
};

const SOURCE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.rs',
  '.go',
  '.java',
  '.kt',
  '.swift',
  '.rb',
  '.php',
  '.cs',
  '.vue',
  '.svelte',
  '.astro',
]);

const FRAMEWORK_DEPS: ReadonlyArray<[string, string]> = [
  ['next', 'Next.js'],
  ['react', 'React'],
  ['vue', 'Vue'],
  ['nuxt', 'Nuxt'],
  ['svelte', 'Svelte'],
  ['@sveltejs/kit', 'SvelteKit'],
  ['@angular/core', 'Angular'],
  ['astro', 'Astro'],
  ['@remix-run/react', 'Remix'],
  ['express', 'Express'],
  ['fastify', 'Fastify'],
  ['hono', 'Hono'],
  ['@nestjs/core', 'NestJS'],
  ['koa', 'Koa'],
  ['vite', 'Vite'],
  ['electron', 'Electron'],
  ['@tauri-apps/api', 'Tauri'],
  ['react-native', 'React Native'],
  ['expo', 'Expo'],
  ['fastapi', 'FastAPI'],
  ['django', 'Django'],
  ['flask', 'Flask'],
  ['starlette', 'Starlette'],
  ['axum', 'Axum'],
  ['actix-web', 'Actix Web'],
  ['rocket', 'Rocket'],
  ['tokio', 'Tokio'],
  ['github.com/gin-gonic/gin', 'Gin'],
  ['github.com/labstack/echo', 'Echo'],
  ['github.com/gofiber/fiber', 'Fiber'],
];

const UI_STACK_DEPS: ReadonlyArray<[string, string]> = [
  ['tailwindcss', 'Tailwind CSS'],
  ['@tailwindcss/vite', 'Tailwind CSS'],
  ['@radix-ui/react-dialog', 'Radix UI'],
  ['@radix-ui/react-slot', 'Radix UI'],
  ['@mui/material', 'Material UI'],
  ['antd', 'Ant Design'],
  ['@chakra-ui/react', 'Chakra UI'],
  ['styled-components', 'styled-components'],
  ['@emotion/react', 'Emotion'],
  ['sass', 'Sass/SCSS'],
  ['framer-motion', 'Framer Motion'],
  ['gsap', 'GSAP'],
  ['lucide-react', 'Lucide Icons'],
  ['lucide-vue-next', 'Lucide Icons'],
  ['class-variance-authority', 'shadcn/cva'],
];

const SIGNAL_DEFINITIONS: ReadonlyArray<{
  key: SecuritySignalKey;
  label: string;
  deps: RegExp[];
  code: RegExp[];
}> = [
  {
    key: 'auth',
    label: 'Authentication & Sessions',
    deps: [/^(next-auth|@auth\/|passport|jsonwebtoken|jose|lucia|@clerk\/|@supabase\/auth|firebase-admin|bcrypt|argon2|pyjwt|python-jose|authlib)/i],
    code: [/\b(jwt\.verify|jwt\.sign|oauth|passport\.|session\s*\[|Authorization|Bearer\s+|login|signup|requireAuth|verifyToken)\b/i],
  },
  {
    key: 'secrets',
    label: 'Secrets & Environment Config',
    deps: [/^(dotenv|@t3-oss\/env|python-dotenv|pydantic-settings)/i],
    code: [/process\.env\.|os\.environ|os\.getenv|std::env::var|dotenv|API_KEY|SECRET_KEY|ACCESS_TOKEN/],
  },
  {
    key: 'database',
    label: 'Database & Persistence',
    deps: [/^(prisma|@prisma\/client|drizzle-orm|mongoose|sequelize|typeorm|pg|mysql2|better-sqlite3|sqlite3|redis|ioredis|sqlalchemy|sqlmodel|psycopg|asyncpg|sqlx|diesel|gorm\.io)/i],
    code: [/\b(SELECT\s+.+\s+FROM|INSERT\s+INTO|UPDATE\s+.+\s+SET|DELETE\s+FROM|PrismaClient|drizzle\(|mongoose\.connect|createPool|sqlite3)\b/i],
  },
  {
    key: 'network',
    label: 'Outbound HTTP / API Calls',
    deps: [/^(axios|got|undici|node-fetch|@tanstack\/react-query|graphql|socket\.io|ws|httpx|requests|aiohttp|reqwest)/i],
    code: [/\b(fetch\(|axios\.|http\.request|https\.request|WebSocket|GraphQL|requests\.(get|post)|httpx\.)/],
  },
  {
    key: 'crypto',
    label: 'Cryptography & Signing',
    deps: [/^(crypto-js|tweetnacl|libsodium|@noble\/|cryptography|ring|sha2|ed25519)/i],
    code: [/\b(node:crypto|createHash|createHmac|createCipheriv|subtle\.digest|crypto\.randomBytes|hashlib|hmac\.new)\b/],
  },
  {
    key: 'exec',
    label: 'Shell / Process Execution',
    deps: [/^(execa|shelljs|cross-spawn)/i],
    code: [/\b(child_process|execFileSync|execSync|spawnSync|subprocess\.(run|Popen|check_output)|os\.system|exec\.Command|Command::new)\b/],
  },
  {
    key: 'fileUpload',
    label: 'File Uploads & Filesystem Writes',
    deps: [/^(multer|formidable|busboy|@aws-sdk\/client-s3|boto3|python-multipart)/i],
    code: [/\b(multer|formidable|multipart\/form-data|PutObjectCommand|s3\.upload|writeFileSync|fs\.writeFile|upload_file)\b/i],
  },
  {
    key: 'payments',
    label: 'Payments & Billing',
    deps: [/^(stripe|@stripe\/|paypal|paddle|lemonsqueezy|razorpay)/i],
    code: [/\b(stripe\.|checkout\.sessions|PaymentIntent|billing|subscription\.create)\b/i],
  },
  {
    key: 'webhooks',
    label: 'Webhooks & Event Signatures',
    deps: [/^(svix|standardwebhooks)/i],
    code: [/\b(webhook|constructEvent|x-hub-signature|x-signature|svix-signature)\b/i],
  },
];

function safeReadText(filePath: string, maxBytes = 128 * 1024): string | undefined {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size > maxBytes) return undefined;
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return undefined;
  }
}

function fileExists(filePath: string): boolean {
  try {
    return fs.existsSync(filePath);
  } catch {
    return false;
  }
}

function collectFiles(
  rootDir: string,
  maxFiles = 280,
): { files: string[]; directories: string[] } {
  const files: string[] = [];
  const directories = new Set<string>();

  function walk(dir: string, depth: number): void {
    if (files.length >= maxFiles || depth > 5) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      if (entry.name.startsWith('.') && entry.name !== '.github') continue;

      const full = path.join(dir, entry.name);
      const rel = path.relative(rootDir, full).split(path.sep).join('/');

      if (entry.isDirectory()) {
        if (depth <= 1) directories.add(rel);
        walk(full, depth + 1);
      } else if (entry.isFile()) {
        files.push(rel);
        if (files.length >= maxFiles) return;
      }
    }
  }

  walk(rootDir, 0);
  return { files, directories: [...directories].sort() };
}

function parsePyprojectDeps(content: string): { name?: string; description?: string; version?: string; deps: string[]; devDeps: string[] } {
  const nameMatch = content.match(/^\s*name\s*=\s*["']([^"']+)["']/m);
  const descMatch = content.match(/^\s*description\s*=\s*["']([^"']+)["']/m);
  const verMatch = content.match(/^\s*version\s*=\s*["']([^"']+)["']/m);
  const deps: string[] = [];
  const devDeps: string[] = [];

  const depArrayMatch = content.match(/^\s*dependencies\s*=\s*\[([\s\S]*?)\]/m);
  if (depArrayMatch?.[1]) {
    for (const m of depArrayMatch[1].matchAll(/["']([A-Za-z0-9_.-]+)/g)) {
      if (m[1]) deps.push(m[1].toLowerCase());
    }
  }

  const poetryDeps = content.match(/\[tool\.poetry\.dependencies\]([\s\S]*?)(?:\n\[|$)/);
  if (poetryDeps?.[1]) {
    for (const line of poetryDeps[1].split('\n')) {
      const m = line.match(/^\s*([A-Za-z0-9_.-]+)\s*=/);
      if (m?.[1] && m[1].toLowerCase() !== 'python') {
        deps.push(m[1].toLowerCase());
      }
    }
  }

  const devSection = content.match(/\[(?:tool\.poetry\.group\.dev\.dependencies|project\.optional-dependencies)\]([\s\S]*?)(?:\n\[|$)/);
  if (devSection?.[1]) {
    for (const m of devSection[1].matchAll(/^\s*["']?([A-Za-z0-9_.-]+)["']?\s*(?:=|[><=])/gm)) {
      if (m[1]) devDeps.push(m[1].toLowerCase());
    }
  }

  return {
    name: nameMatch?.[1],
    description: descMatch?.[1],
    version: verMatch?.[1],
    deps,
    devDeps,
  };
}

function parseCargoDeps(content: string): { name?: string; description?: string; version?: string; deps: string[]; devDeps: string[] } {
  const pkgSection = content.match(/\[package\]([\s\S]*?)(?:\n\[|$)/)?.[1] ?? '';
  const name = pkgSection.match(/^\s*name\s*=\s*["']([^"']+)["']/m)?.[1];
  const description = pkgSection.match(/^\s*description\s*=\s*["']([^"']+)["']/m)?.[1];
  const version = pkgSection.match(/^\s*version\s*=\s*["']([^"']+)["']/m)?.[1];

  const extractSection = (section: string): string[] => {
    const m = content.match(new RegExp(`\\[${section}\\]([\\s\\S]*?)(?:\\n\\[|$)`));
    if (!m?.[1]) return [];
    const out: string[] = [];
    for (const line of m[1].split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const key = trimmed.match(/^([A-Za-z0-9_.-]+)\s*=/);
      if (key?.[1]) out.push(key[1]);
    }
    return out;
  };

  return {
    name,
    description,
    version,
    deps: extractSection('dependencies'),
    devDeps: extractSection('dev-dependencies'),
  };
}

function parseGoMod(content: string): { name?: string; deps: string[] } {
  const moduleMatch = content.match(/^\s*module\s+(\S+)/m);
  const rawModule = moduleMatch?.[1];
  const name = rawModule ? rawModule.split('/').filter(Boolean).pop() : undefined;
  const deps: string[] = [];

  for (const m of content.matchAll(/^\s*require\s+(\S+)\s+\S+/gm)) {
    if (m[1] && m[1] !== '(') deps.push(m[1]);
  }
  const blockMatch = content.match(/require\s*\(([\s\S]*?)\)/g);
  if (blockMatch) {
    for (const block of blockMatch) {
      for (const line of block.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('require') || trimmed === ')') continue;
        const pkg = trimmed.split(/\s+/)[0];
        if (pkg) deps.push(pkg);
      }
    }
  }

  return { name, deps };
}

function extractReadmeSummary(content: string): string | undefined {
  const lines = content.split('\n');
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#')) continue;
    if (line.startsWith('![') || line.startsWith('[![')) continue;
    if (line.startsWith('<')) continue;
    if (line.startsWith('```')) break;
    if (line.startsWith('---')) continue;
    const cleaned = line
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[`*_~]/g, '')
      .trim();
    if (cleaned.length >= 12) {
      return cleaned.length > 220 ? `${cleaned.slice(0, 217)}...` : cleaned;
    }
  }
  return undefined;
}

function detectGitInfo(rootDir: string): { isGitRepo: boolean; branch?: string } {
  try {
    const out = execFileSync('git', ['rev-parse', '--is-inside-work-tree'], {
      cwd: rootDir,
      stdio: ['ignore', 'pipe', 'ignore'],
      encoding: 'utf8',
    }).trim();
    if (out !== 'true') return { isGitRepo: false };
    try {
      const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
        cwd: rootDir,
        stdio: ['ignore', 'pipe', 'ignore'],
        encoding: 'utf8',
      }).trim();
      return { isGitRepo: true, branch: branch || undefined };
    } catch {
      return { isGitRepo: true };
    }
  } catch {
    return { isGitRepo: false };
  }
}

function detectPackageManager(rootDir: string, manifests: string[]): string | undefined {
  if (fileExists(path.join(rootDir, 'pnpm-lock.yaml'))) return 'pnpm';
  if (fileExists(path.join(rootDir, 'bun.lockb')) || fileExists(path.join(rootDir, 'bun.lock'))) return 'bun';
  if (fileExists(path.join(rootDir, 'yarn.lock'))) return 'yarn';
  if (fileExists(path.join(rootDir, 'package-lock.json'))) return 'npm';
  if (fileExists(path.join(rootDir, 'uv.lock'))) return 'uv';
  if (fileExists(path.join(rootDir, 'poetry.lock'))) return 'poetry';
  if (manifests.includes('Cargo.toml')) return 'cargo';
  if (manifests.includes('go.mod')) return 'go';
  if (manifests.includes('package.json')) return 'npm';
  return undefined;
}

export function scanRepository(rootDir: string): RepoScan {
  const absRoot = path.resolve(rootDir);
  const { files, directories } = collectFiles(absRoot);

  const manifests: string[] = [];
  const dependencies = new Set<string>();
  const devDependencies = new Set<string>();
  let name = path.basename(absRoot);
  let description = '';
  let version: string | undefined;

  const pkgPath = path.join(absRoot, 'package.json');
  const pkgRaw = safeReadText(pkgPath);
  if (pkgRaw) {
    manifests.push('package.json');
    try {
      const pkg = JSON.parse(pkgRaw) as {
        name?: string;
        description?: string;
        version?: string;
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
        peerDependencies?: Record<string, string>;
      };
      if (pkg.name) name = pkg.name;
      if (pkg.description) description = pkg.description;
      if (pkg.version) version = pkg.version;
      for (const k of Object.keys(pkg.dependencies ?? {})) dependencies.add(k);
      for (const k of Object.keys(pkg.peerDependencies ?? {})) dependencies.add(k);
      for (const k of Object.keys(pkg.devDependencies ?? {})) devDependencies.add(k);
    } catch {
      // Ignore malformed package.json
    }
  }

  const pyRaw = safeReadText(path.join(absRoot, 'pyproject.toml'));
  if (pyRaw) {
    manifests.push('pyproject.toml');
    const parsed = parsePyprojectDeps(pyRaw);
    if (!pkgRaw && parsed.name) name = parsed.name;
    if (!description && parsed.description) description = parsed.description;
    if (!version && parsed.version) version = parsed.version;
    for (const d of parsed.deps) dependencies.add(d);
    for (const d of parsed.devDeps) devDependencies.add(d);
  }

  const cargoRaw = safeReadText(path.join(absRoot, 'Cargo.toml'));
  if (cargoRaw) {
    manifests.push('Cargo.toml');
    const parsed = parseCargoDeps(cargoRaw);
    if (!pkgRaw && !pyRaw && parsed.name) name = parsed.name;
    if (!description && parsed.description) description = parsed.description;
    if (!version && parsed.version) version = parsed.version;
    for (const d of parsed.deps) dependencies.add(d);
    for (const d of parsed.devDeps) devDependencies.add(d);
  }

  const goRaw = safeReadText(path.join(absRoot, 'go.mod'));
  if (goRaw) {
    manifests.push('go.mod');
    const parsed = parseGoMod(goRaw);
    if (!pkgRaw && !pyRaw && !cargoRaw && parsed.name) name = parsed.name;
    for (const d of parsed.deps) dependencies.add(d);
  }

  let readmeSummary: string | undefined;
  for (const candidate of ['README.md', 'readme.md', 'README.MD']) {
    const raw = safeReadText(path.join(absRoot, candidate));
    if (raw) {
      readmeSummary = extractReadmeSummary(raw);
      break;
    }
  }
  if (!description && readmeSummary) {
    description = readmeSummary;
  }

  const langCounts = new Map<string, number>();
  for (const rel of files) {
    const ext = path.extname(rel).toLowerCase();
    const lang = EXT_TO_LANGUAGE[ext];
    if (lang) {
      langCounts.set(lang, (langCounts.get(lang) ?? 0) + 1);
    }
  }
  const languages = [...langCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([lang]) => lang);

  if (manifests.includes('pyproject.toml') && !languages.includes('Python')) languages.push('Python');
  if (manifests.includes('Cargo.toml') && !languages.includes('Rust')) languages.push('Rust');
  if (manifests.includes('go.mod') && !languages.includes('Go')) languages.push('Go');

  const allDeps = new Set<string>([...dependencies, ...devDependencies]);
  const frameworks: string[] = [];
  for (const [dep, label] of FRAMEWORK_DEPS) {
    const found =
      allDeps.has(dep) ||
      [...allDeps].some((d) => d.startsWith(`${dep}/`) || d.toLowerCase() === dep.toLowerCase());
    if (found && !frameworks.includes(label)) frameworks.push(label);
  }

  const uiStack: string[] = [];
  for (const [dep, label] of UI_STACK_DEPS) {
    if (allDeps.has(dep) && !uiStack.includes(label)) uiStack.push(label);
  }
  if (fileExists(path.join(absRoot, 'components.json')) && !uiStack.includes('shadcn/ui')) {
    uiStack.push('shadcn/ui');
  }
  if (files.some((f) => f.endsWith('.module.css') || f.endsWith('.module.scss'))) {
    uiStack.push('CSS Modules');
  }
  if (files.some((f) => f.endsWith('.swift')) && !uiStack.includes('SwiftUI')) {
    const swiftHasUI = files
      .filter((f) => f.endsWith('.swift'))
      .slice(0, 20)
      .some((f) => (safeReadText(path.join(absRoot, f)) ?? '').includes('import SwiftUI'));
    if (swiftHasUI) uiStack.push('SwiftUI');
  }

  const hasUI =
    uiStack.length > 0 ||
    frameworks.some((f) =>
      ['React', 'Next.js', 'Vue', 'Nuxt', 'Svelte', 'SvelteKit', 'Angular', 'Astro', 'Remix', 'React Native', 'Expo', 'Electron', 'Tauri'].includes(f),
    ) ||
    files.some((f) => ['.tsx', '.jsx', '.vue', '.svelte', '.astro', '.css', '.scss'].includes(path.extname(f)));

  const securitySignals = {} as Record<SecuritySignalKey, SecuritySignalSummary>;
  for (const def of SIGNAL_DEFINITIONS) {
    const evidence: string[] = [];
    for (const dep of allDeps) {
      if (def.deps.some((re) => re.test(dep))) {
        evidence.push(`dep:${dep}`);
        if (evidence.length >= 4) break;
      }
    }
    securitySignals[def.key] = {
      key: def.key,
      label: def.label,
      detected: evidence.length > 0,
      evidence,
    };
  }

  // Scan up to 160 source files for code-level security evidence.
  const sourceFiles = files.filter((f) => {
    const ext = path.extname(f).toLowerCase();
    return SOURCE_EXTENSIONS.has(ext) && !/\.(test|spec)\./.test(f) && !f.startsWith('tests/');
  });
  for (const rel of sourceFiles.slice(0, 160)) {
    const content = safeReadText(path.join(absRoot, rel), 64 * 1024);
    if (!content) continue;
    for (const def of SIGNAL_DEFINITIONS) {
      const sig = securitySignals[def.key];
      if (sig.evidence.length >= 4) continue;
      if (def.code.some((re) => re.test(content))) {
        sig.detected = true;
        if (!sig.evidence.includes(rel)) sig.evidence.push(rel);
      }
    }
  }

  const hasTests =
    files.some((f) => /(^|\/)(tests?|__tests__|spec)\//.test(f) || /\.(test|spec)\.[a-z]+$/i.test(f)) ||
    [...devDependencies].some((d) => ['vitest', 'jest', 'mocha', 'pytest', 'playwright', '@playwright/test'].includes(d));

  const hasCI =
    files.some((f) => f.startsWith('.github/workflows/')) ||
    fileExists(path.join(absRoot, '.gitlab-ci.yml')) ||
    fileExists(path.join(absRoot, '.circleci/config.yml'));

  const gitInfo = detectGitInfo(absRoot);

  const existingDocs = {
    product: fileExists(path.join(absRoot, PRINCIPLE_FILES.product)),
    design: fileExists(path.join(absRoot, PRINCIPLE_FILES.design)),
    security: fileExists(path.join(absRoot, PRINCIPLE_FILES.security)),
  } satisfies Record<PrincipleKind, boolean>;

  const existingAgentFiles = AGENT_CONTEXT_FILES.filter((f) => fileExists(path.join(absRoot, f)));

  return {
    rootDir: absRoot,
    name,
    description,
    version,
    languages,
    frameworks,
    uiStack,
    packageManager: detectPackageManager(absRoot, manifests),
    manifests,
    directories,
    dependencies: [...dependencies].sort(),
    devDependencies: [...devDependencies].sort(),
    securitySignals,
    hasUI,
    hasTests,
    hasCI,
    isGitRepo: gitInfo.isGitRepo,
    gitBranch: gitInfo.branch,
    existingDocs,
    existingAgentFiles: [...existingAgentFiles],
    readmeSummary,
  };
}
