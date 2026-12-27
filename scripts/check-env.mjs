#!/usr/bin/env node
/**
 * Kiểm tra biến môi trường trước khi chạy `docker compose ... up` (user-service).
 *
 * Chạy trước compose để một biến bị thiếu/yếu báo lỗi dễ đọc, thay vì lỗi nội suy
 * `${VAR:?set VAR}` khó hiểu hoặc container boot lên rồi crash.
 *
 * Cách dùng:
 *   node scripts/check-env.mjs                      # kiểm tra ./docker.env (file env của compose)
 *   node scripts/check-env.mjs .env                 # kiểm tra file khác
 *   node scripts/check-env.mjs docker.env   (dùng tham số vị trí: Node tự bắt cờ --env-file)
 *
 * Nội dung kiểm tra (bám sát các điểm thực sự gây lỗi trong repo):
 *   - Nội suy của docker-compose.yml: REDIS_PASSWORD, RABBITMQ_USER_SERVICE_PASSWORD
 *   - main.ts: các khoá RPC_KEY_* (>= 32 ký tự)
 *   - getJwtTokensConfig(): JWT_ACCESS_SECRET (hoặc JWT_SECRET), JWT_REFRESH_SECRET
 *   - Prisma: DATABASE_URL, hoặc đủ bộ POSTGRES_* để dựng URL
 *   - Chỉ cảnh báo: CORS_ALLOWED_ORIGINS, THIRD_QUEUE, giá trị placeholder trong production
 *
 * Không bao giờ in giá trị secret — chỉ in tên biến. Biến môi trường của shell được ưu tiên
 * hơn file, đúng thứ tự nội suy của `docker compose --env-file` (shell > --env-file > .env).
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';

const MIN_SECRET_LENGTH = 32;
const DEFAULT_ENV_FILE = 'docker.env';
const POSTGRES_PARTS = [
  'POSTGRES_HOST',
  'POSTGRES_PORT',
  'POSTGRES_DB',
  'POSTGRES_USER',
  'POSTGRES_PASSWORD',
];
const PLACEHOLDER_PATTERN = /replace-with|change[_-]?me|<[^>]+>|example\.com|your[-_]?/i;

const REQUIRED = [
  ['REDIS_PASSWORD', 'docker-compose.yml dựng REDIS_URL từ biến này và Redis yêu cầu mật khẩu'],
  ['RABBITMQ_USER_SERVICE_PASSWORD', 'docker-compose.yml bắt buộc biến này cho tài khoản user_svc'],
  ['JWT_REFRESH_SECRET', 'jwt-sign.config.ts từ chối khởi động nếu thiếu secret ký refresh token'],
];

function parseArgs(argv) {
  let file = DEFAULT_ENV_FILE;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      return { help: true, file };
    }
    if (arg === '--env-file' || arg === '--file' || arg === '-f') {
      const value = argv[++i];
      if (!value) throw new Error(`${arg} cần một đường dẫn`);
      file = value;
      continue;
    }
    if (arg.startsWith('-')) throw new Error(`Tùy chọn không hợp lệ: ${arg}`);
    file = arg;
  }
  return { help: false, file };
}

/**
 * Parser dotenv tối giản: `KEY=value`, `export` tùy chọn, giá trị có nháy, và comment `#`.
 * Cố ý không dùng dependency để preflight chạy được trước khi cài package.
 */
function parseEnvFile(text) {
  const values = new Map();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;

    let value = match[2].trim();
    if (value.startsWith('"') || value.startsWith("'")) {
      const quote = value[0];
      const end = value.indexOf(quote, 1);
      value = end === -1 ? value.slice(1) : value.slice(1, end);
    } else {
      const comment = value.indexOf(' #');
      if (comment !== -1) value = value.slice(0, comment);
      value = value.trim();
    }
    values.set(match[1], value);
  }
  return values;
}

function buildReader(fileValues) {
  // Shell ưu tiên hơn file, giống nội suy của `docker compose --env-file`.
  const get = (key) => {
    const fromShell = process.env[key]?.trim();
    if (fromShell) return fromShell;
    return (fileValues.get(key) ?? '').trim();
  };
  const has = (key) => get(key).length > 0;
  return { get, has };
}

function isPositiveInteger(value) {
  return /^[1-9]\d*$/.test(value);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(
      'Cách dùng: node scripts/check-env.mjs [--env-file <path>] [path]\n' +
        `File mặc định: ${DEFAULT_ENV_FILE}\n`,
    );
    return 0;
  }

  const filePath = resolve(process.cwd(), args.file);
  const relPath = relative(process.cwd(), filePath);
  const displayPath = relPath && !relPath.startsWith('..') ? relPath : filePath;

  if (!existsSync(filePath)) {
    process.stderr.write(
      `\n✖ Không tìm thấy file env: ${displayPath}\n` +
        '  Tạo file từ template rồi điền giá trị thật:\n' +
        '    cp docker.env.example docker.env\n',
    );
    return 1;
  }

  const { get, has } = buildReader(parseEnvFile(readFileSync(filePath, 'utf8')));
  const errors = [];
  const warnings = [];

  const error = (key, message) => errors.push(`${key}: ${message}`);
  const warn = (key, message) => warnings.push(`${key}: ${message}`);

  // ── Biến bắt buộc ────────────────────────────────────────────────────────
  for (const [key, why] of REQUIRED) {
    if (!has(key)) error(key, `đang thiếu (${why})`);
  }

  const jwtAccessSecret = get('JWT_ACCESS_SECRET') || get('JWT_SECRET');
  if (!jwtAccessSecret) {
    error(
      'JWT_ACCESS_SECRET',
      'đang thiếu (hoặc đặt JWT_SECRET); ứng dụng sẽ fail-fast khi khởi động',
    );
  }

  // ── Database: DATABASE_URL, hoặc đủ bộ POSTGRES_* để Prisma dựng URL ─────
  if (!has('DATABASE_URL')) {
    for (const key of POSTGRES_PARTS) {
      if (!has(key)) {
        error(
          key,
          'cần DATABASE_URL hoặc đủ bộ POSTGRES_* (Prisma dựng connection string từ parts)',
        );
      }
    }
  }

  // ── Kiểm tra định dạng/giá trị ───────────────────────────────────────────
  // S-04: one key per service pair; RPC_ACTOR_SECRET only fills in for a pair whose key is unset.
  for (const key of [
    'RPC_KEY_GATEWAY_USER',
    'RPC_KEY_TUTOR_USER',
    'RPC_KEY_THIRD_USER',
    'RPC_ACTOR_SECRET',
  ]) {
    const value = get(key);
    if (value && value.length < MIN_SECRET_LENGTH) {
      error(key, `quá ngắn (${value.length} ký tự, cần >= ${MIN_SECRET_LENGTH})`);
    } else if (!value && key !== 'RPC_ACTOR_SECRET' && !get('RPC_ACTOR_SECRET')) {
      error(key, 'đang thiếu (main.ts từ chối khởi động nếu không có khoá RPC)');
    }
  }
  if (jwtAccessSecret && jwtAccessSecret.length < MIN_SECRET_LENGTH) {
    warn('JWT_ACCESS_SECRET', `ngắn hơn ${MIN_SECRET_LENGTH} ký tự — nên dùng secret dài hơn`);
  }

  for (const key of ['POSTGRES_PORT', 'REDIS_PORT']) {
    const value = get(key);
    if (value && !isPositiveInteger(value)) {
      error(key, 'phải là số nguyên dương');
    }
  }

  const nodeEnv = get('NODE_ENV') || 'production'; // compose mặc định production
  if (nodeEnv !== 'development' && nodeEnv !== 'test' && nodeEnv !== 'production') {
    warn('NODE_ENV', 'nên là development, test hoặc production');
  }

  // Giá trị mẫu không được lọt vào boot production.
  if (nodeEnv === 'production') {
    const placeholderKeys = [
      ...REQUIRED.map(([key]) => key),
      'JWT_ACCESS_SECRET',
      'JWT_REFRESH_SECRET',
      'JWT_SECRET',
      'RPC_KEY_GATEWAY_USER',
      'RPC_KEY_TUTOR_USER',
      'RPC_KEY_THIRD_USER',
      'RPC_ACTOR_SECRET',
    ];
    for (const key of placeholderKeys) {
      const value = get(key);
      if (value && PLACEHOLDER_PATTERN.test(value)) {
        error(key, 'vẫn là giá trị mẫu (placeholder) khi NODE_ENV=production');
      }
    }
  }

  // ── Cảnh báo không chặn boot ─────────────────────────────────────────────
  if (!has('CORS_ALLOWED_ORIGINS') && !has('CORS_ORIGIN')) {
    warn('CORS_ALLOWED_ORIGINS', 'chưa đặt — trình duyệt sẽ bị CORS chặn ở môi trường thật');
  }
  // Tên biến của gateway: user-service không đọc.
  for (const [wrong, right] of [
    ['CORS_ORIGINS', 'CORS_ALLOWED_ORIGINS'],
    ['TRUST_PROXY_HOPS', 'TRUST_PROXY'],
  ]) {
    if (has(wrong)) warn(wrong, `không được đọc, dùng ${right}`);
  }
  if (!has('THIRD_QUEUE')) {
    warn('THIRD_QUEUE', 'chưa đặt — RPC client dùng mặc định third_queue');
  }

  // ── Báo cáo ──────────────────────────────────────────────────────────────
  if (errors.length > 0) {
    process.stderr.write(`\n✖ Kiểm tra env thất bại cho ${displayPath}\n`);
    for (const message of errors) process.stderr.write(`  ✖ ${message}\n`);
    if (warnings.length > 0) {
      process.stderr.write('\nCảnh báo:\n');
      for (const message of warnings) process.stderr.write(`  ⚠ ${message}\n`);
    }
    process.stderr.write(
      `\n${errors.length} lỗi. Sửa ${displayPath} trước khi chạy docker compose.\n`,
    );
    return 1;
  }

  process.stdout.write(`\n✔ Kiểm tra env hợp lệ cho ${displayPath}\n`);
  if (warnings.length > 0) {
    for (const message of warnings) process.stdout.write(`  ⚠ ${message}\n`);
  }
  return 0;
}

try {
  process.exitCode = main();
} catch (err) {
  process.stderr.write(`✖ Kiểm tra env bị lỗi: ${err instanceof Error ? err.message : err}\n`);
  process.exitCode = 1;
}
