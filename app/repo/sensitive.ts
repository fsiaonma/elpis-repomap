/**
 * Decides which files must never be read, sent to a model, or written into a
 * report (sdd/part1-mvp/spec.md §7.3).
 *
 * Matching is by file name and path only. File contents are not scanned, so a
 * secret pasted into an ordinary source file is not detected.
 */

const ENV_TEMPLATE_WORDS = new Set(['example', 'sample', 'template', 'dist', 'defaults']);

const KEY_MATERIAL_EXTENSIONS = new Set([
  '.pem',
  '.key',
  '.p12',
  '.pfx',
  '.jks',
  '.keystore',
  '.ppk',
  '.kdbx',
  '.tfstate',
]);

const SSH_PRIVATE_KEYS = new Set(['id_rsa', 'id_dsa', 'id_ecdsa', 'id_ed25519']);

const CREDENTIAL_FILE_NAMES = new Set([
  '.npmrc',
  '.pypirc',
  '.netrc',
  '_netrc',
  '.htpasswd',
  '.git-credentials',
  '.dockercfg',
  '.secrets',
  'kubeconfig',
  'credentials.json',
  'credentials.yml',
  'credentials.yaml',
  'secret.json',
  'secret.yml',
  'secret.yaml',
  'secrets.json',
  'secrets.yml',
  'secrets.yaml',
  'terraform.tfstate.backup',
]);

const CREDENTIAL_NAME_PATTERNS = [
  /^client_secret.*\.json$/,
  /^service[-_]?account.*\.json$/,
];

/** Directories whose whole content is credentials. */
const CREDENTIAL_DIRECTORIES = new Set(['.ssh', '.gnupg', '.aws', '.kube']);

function isEnvFile(name: string): boolean {
  // ".env", ".env.local", ".env.production" — but not ".env.example".
  if (name === '.env') {
    return true;
  }
  if (name.startsWith('.env.')) {
    const last = name.split('.').pop() ?? '';
    return !ENV_TEMPLATE_WORDS.has(last);
  }
  // "prod.env", "local.env" — but not "example.env".
  if (name.endsWith('.env')) {
    const stem = name.slice(0, -'.env'.length);
    return !ENV_TEMPLATE_WORDS.has(stem);
  }
  return false;
}

/**
 * @param relativePath Path relative to the repository root, with `/` separators.
 */
export function isSensitivePath(relativePath: string): boolean {
  const segments = relativePath.toLowerCase().split('/');
  const name = segments[segments.length - 1] ?? '';
  const directories = segments.slice(0, -1);

  if (directories.some((dir) => CREDENTIAL_DIRECTORIES.has(dir))) {
    return true;
  }
  if (directories[directories.length - 1] === '.docker' && name === 'config.json') {
    return true;
  }

  if (isEnvFile(name)) {
    return true;
  }
  if (SSH_PRIVATE_KEYS.has(name) || CREDENTIAL_FILE_NAMES.has(name)) {
    return true;
  }
  if (CREDENTIAL_NAME_PATTERNS.some((pattern) => pattern.test(name))) {
    return true;
  }

  const dot = name.lastIndexOf('.');
  const extension = dot > 0 ? name.slice(dot) : '';
  if (KEY_MATERIAL_EXTENSIONS.has(extension)) {
    return true;
  }
  // "prod.tfvars" holds real values; "prod.tfvars.example" is a template.
  if (extension === '.tfvars') {
    return true;
  }

  return false;
}
