import type { StackCategory } from '../../evidence/types';

/**
 * The technologies the stack analyzer can name, and what gives each one away.
 *
 * A technology is reported only when the repository declares it (a
 * dependency, a manifest field) or carries its configuration file. Nothing is
 * guessed from code. A technology missing from this list is simply not
 * reported; adding one is a one-line change.
 */
export interface Technology {
  /** Stable key, also used in claim ids. */
  id: string;
  name: string;
  category: StackCategory;
  /** npm package names. A trailing `/*` matches every package of a scope. */
  npm?: string[];
  /** PyPI package names, lower case with `-`. */
  python?: string[];
  /** Matched against the path relative to the repository root. */
  files?: RegExp[];
}

/** `name` at any depth, optionally followed by one of the extensions. */
function named(name: string, extensions?: string): RegExp {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|/)${escaped}${extensions ? `\\.(?:${extensions})` : ''}$`);
}

const SCRIPT = '[cm]?[jt]s';
const RC = 'json|ya?ml|[cm]?js|toml';

export const TECHNOLOGIES: Technology[] = [
  // ---- languages ----
  { id: 'typescript', name: 'TypeScript', category: 'language', npm: ['typescript'], files: [named('tsconfig.json')] },

  // ---- runtimes ----
  { id: 'nodejs', name: 'Node.js', category: 'runtime', files: [named('.nvmrc'), named('.node-version')] },
  { id: 'bun', name: 'Bun', category: 'runtime', files: [named('bun.lockb'), named('bun.lock'), named('bunfig.toml')] },
  { id: 'deno', name: 'Deno', category: 'runtime', files: [named('deno.json'), named('deno.jsonc')] },
  { id: 'electron', name: 'Electron', category: 'runtime', npm: ['electron'] },

  // ---- frameworks ----
  { id: 'elpis', name: 'elpis', category: 'framework', npm: ['@fsiaonma/elpis'] },
  { id: 'react', name: 'React', category: 'framework', npm: ['react'] },
  { id: 'vue', name: 'Vue', category: 'framework', npm: ['vue'] },
  { id: 'angular', name: 'Angular', category: 'framework', npm: ['@angular/core'], files: [named('angular.json')] },
  { id: 'svelte', name: 'Svelte', category: 'framework', npm: ['svelte'], files: [named('svelte.config', SCRIPT)] },
  { id: 'solid', name: 'Solid', category: 'framework', npm: ['solid-js'] },
  { id: 'preact', name: 'Preact', category: 'framework', npm: ['preact'] },
  { id: 'nextjs', name: 'Next.js', category: 'framework', npm: ['next'], files: [named('next.config', SCRIPT)] },
  { id: 'nuxt', name: 'Nuxt', category: 'framework', npm: ['nuxt', 'nuxt3'], files: [named('nuxt.config', SCRIPT)] },
  { id: 'remix', name: 'Remix', category: 'framework', npm: ['@remix-run/react', '@remix-run/node'] },
  { id: 'astro', name: 'Astro', category: 'framework', npm: ['astro'], files: [named('astro.config', SCRIPT)] },
  { id: 'sveltekit', name: 'SvelteKit', category: 'framework', npm: ['@sveltejs/kit'] },
  { id: 'gatsby', name: 'Gatsby', category: 'framework', npm: ['gatsby'] },
  { id: 'express', name: 'Express', category: 'framework', npm: ['express'] },
  { id: 'koa', name: 'Koa', category: 'framework', npm: ['koa'] },
  { id: 'fastify', name: 'Fastify', category: 'framework', npm: ['fastify'] },
  { id: 'nestjs', name: 'NestJS', category: 'framework', npm: ['@nestjs/core'], files: [named('nest-cli.json')] },
  { id: 'hono', name: 'Hono', category: 'framework', npm: ['hono'] },
  { id: 'egg', name: 'Egg.js', category: 'framework', npm: ['egg'] },
  { id: 'react-native', name: 'React Native', category: 'framework', npm: ['react-native'] },
  { id: 'expo', name: 'Expo', category: 'framework', npm: ['expo'] },
  { id: 'tauri', name: 'Tauri', category: 'framework', npm: ['@tauri-apps/api', '@tauri-apps/cli'] },
  { id: 'django', name: 'Django', category: 'framework', python: ['django'] },
  { id: 'flask', name: 'Flask', category: 'framework', python: ['flask'] },
  { id: 'fastapi', name: 'FastAPI', category: 'framework', python: ['fastapi'] },
  { id: 'starlette', name: 'Starlette', category: 'framework', python: ['starlette'] },
  { id: 'tornado', name: 'Tornado', category: 'framework', python: ['tornado'] },
  { id: 'aiohttp', name: 'aiohttp', category: 'framework', python: ['aiohttp'] },

  // ---- UI ----
  { id: 'element-plus', name: 'Element Plus', category: 'ui', npm: ['element-plus'] },
  { id: 'ant-design', name: 'Ant Design', category: 'ui', npm: ['antd', 'ant-design-vue'] },
  { id: 'mui', name: 'MUI', category: 'ui', npm: ['@mui/material'] },
  { id: 'chakra-ui', name: 'Chakra UI', category: 'ui', npm: ['@chakra-ui/react'] },
  { id: 'radix-ui', name: 'Radix UI', category: 'ui', npm: ['radix-ui', '@radix-ui/*'] },
  { id: 'vuetify', name: 'Vuetify', category: 'ui', npm: ['vuetify'] },
  { id: 'naive-ui', name: 'Naive UI', category: 'ui', npm: ['naive-ui'] },
  { id: 'bootstrap', name: 'Bootstrap', category: 'ui', npm: ['bootstrap'] },
  {
    id: 'tailwindcss',
    name: 'Tailwind CSS',
    category: 'ui',
    npm: ['tailwindcss'],
    files: [named('tailwind.config', SCRIPT)],
  },
  { id: 'sass', name: 'Sass', category: 'ui', npm: ['sass', 'node-sass', 'sass-embedded'] },
  { id: 'less', name: 'Less', category: 'ui', npm: ['less'] },
  { id: 'styled-components', name: 'styled-components', category: 'ui', npm: ['styled-components'] },
  { id: 'emotion', name: 'Emotion', category: 'ui', npm: ['@emotion/react', '@emotion/styled'] },
  { id: 'streamlit', name: 'Streamlit', category: 'ui', python: ['streamlit'] },
  { id: 'gradio', name: 'Gradio', category: 'ui', python: ['gradio'] },

  // ---- state ----
  { id: 'pinia', name: 'Pinia', category: 'state', npm: ['pinia'] },
  { id: 'vuex', name: 'Vuex', category: 'state', npm: ['vuex'] },
  { id: 'redux', name: 'Redux', category: 'state', npm: ['redux', '@reduxjs/toolkit'] },
  { id: 'zustand', name: 'Zustand', category: 'state', npm: ['zustand'] },
  { id: 'mobx', name: 'MobX', category: 'state', npm: ['mobx'] },
  { id: 'jotai', name: 'Jotai', category: 'state', npm: ['jotai'] },
  { id: 'xstate', name: 'XState', category: 'state', npm: ['xstate'] },
  {
    id: 'tanstack-query',
    name: 'TanStack Query',
    category: 'state',
    npm: ['@tanstack/react-query', '@tanstack/vue-query', 'react-query'],
  },

  // ---- build ----
  { id: 'vite', name: 'Vite', category: 'build', npm: ['vite'], files: [named('vite.config', SCRIPT)] },
  { id: 'webpack', name: 'webpack', category: 'build', npm: ['webpack'], files: [named('webpack.config', SCRIPT)] },
  { id: 'rollup', name: 'Rollup', category: 'build', npm: ['rollup'], files: [named('rollup.config', SCRIPT)] },
  { id: 'rolldown', name: 'Rolldown', category: 'build', npm: ['rolldown'] },
  { id: 'rspack', name: 'Rspack', category: 'build', npm: ['@rspack/core'], files: [named('rspack.config', SCRIPT)] },
  { id: 'esbuild', name: 'esbuild', category: 'build', npm: ['esbuild'] },
  { id: 'parcel', name: 'Parcel', category: 'build', npm: ['parcel'] },
  { id: 'tsup', name: 'tsup', category: 'build', npm: ['tsup'], files: [named('tsup.config', SCRIPT)] },
  { id: 'swc', name: 'SWC', category: 'build', npm: ['@swc/core'], files: [named('.swcrc')] },
  {
    id: 'babel',
    name: 'Babel',
    category: 'build',
    npm: ['@babel/core'],
    files: [named('babel.config', `${SCRIPT}|json`), named('.babelrc'), named('.babelrc', RC)],
  },
  { id: 'gulp', name: 'Gulp', category: 'build', npm: ['gulp'] },
  { id: 'make', name: 'Make', category: 'build', files: [/(?:^|\/)(?:GNU)?[Mm]akefile$/] },
  { id: 'cmake', name: 'CMake', category: 'build', files: [named('CMakeLists.txt')] },
  { id: 'maven', name: 'Maven', category: 'build', files: [named('pom.xml')] },
  { id: 'gradle', name: 'Gradle', category: 'build', files: [named('build.gradle'), named('build.gradle.kts')] },

  // ---- tests ----
  { id: 'jest', name: 'Jest', category: 'test', npm: ['jest'], files: [named('jest.config', `${SCRIPT}|json`)] },
  { id: 'vitest', name: 'Vitest', category: 'test', npm: ['vitest'], files: [named('vitest.config', SCRIPT)] },
  { id: 'mocha', name: 'Mocha', category: 'test', npm: ['mocha'], files: [named('.mocharc', RC)] },
  {
    id: 'playwright',
    name: 'Playwright',
    category: 'test',
    npm: ['@playwright/test', 'playwright'],
    python: ['playwright'],
    files: [named('playwright.config', SCRIPT)],
  },
  { id: 'cypress', name: 'Cypress', category: 'test', npm: ['cypress'], files: [named('cypress.config', SCRIPT)] },
  { id: 'ava', name: 'AVA', category: 'test', npm: ['ava'] },
  { id: 'jasmine', name: 'Jasmine', category: 'test', npm: ['jasmine', 'jasmine-core'] },
  { id: 'testing-library', name: 'Testing Library', category: 'test', npm: ['@testing-library/*'] },
  { id: 'supertest', name: 'SuperTest', category: 'test', npm: ['supertest'] },
  { id: 'pytest', name: 'pytest', category: 'test', python: ['pytest'], files: [named('pytest.ini'), named('conftest.py')] },
  { id: 'tox', name: 'tox', category: 'test', python: ['tox'], files: [named('tox.ini')] },

  // ---- lint and format ----
  {
    id: 'eslint',
    name: 'ESLint',
    category: 'lint',
    npm: ['eslint'],
    files: [named('eslint.config', SCRIPT), named('.eslintrc'), named('.eslintrc', RC)],
  },
  {
    id: 'prettier',
    name: 'Prettier',
    category: 'lint',
    npm: ['prettier'],
    files: [named('prettier.config', SCRIPT), named('.prettierrc'), named('.prettierrc', RC)],
  },
  {
    id: 'biome',
    name: 'Biome',
    category: 'lint',
    npm: ['@biomejs/biome'],
    files: [named('biome.json'), named('biome.jsonc')],
  },
  { id: 'stylelint', name: 'Stylelint', category: 'lint', npm: ['stylelint'] },
  { id: 'oxlint', name: 'Oxlint', category: 'lint', npm: ['oxlint'] },
  { id: 'husky', name: 'Husky', category: 'lint', npm: ['husky'] },
  { id: 'ruff', name: 'Ruff', category: 'lint', python: ['ruff'], files: [named('ruff.toml'), named('.ruff.toml')] },
  { id: 'black', name: 'Black', category: 'lint', python: ['black'] },
  { id: 'flake8', name: 'Flake8', category: 'lint', python: ['flake8'], files: [named('.flake8')] },
  { id: 'mypy', name: 'mypy', category: 'lint', python: ['mypy'], files: [named('mypy.ini')] },
  { id: 'pylint', name: 'Pylint', category: 'lint', python: ['pylint'], files: [named('.pylintrc')] },
  { id: 'pre-commit', name: 'pre-commit', category: 'lint', python: ['pre-commit'], files: [named('.pre-commit-config.yaml')] },

  // ---- package managers ----
  { id: 'npm', name: 'npm', category: 'package-manager', files: [named('package-lock.json'), named('npm-shrinkwrap.json')] },
  { id: 'yarn', name: 'Yarn', category: 'package-manager', files: [named('yarn.lock'), named('.yarnrc.yml')] },
  { id: 'pnpm', name: 'pnpm', category: 'package-manager', files: [named('pnpm-lock.yaml')] },
  { id: 'pip', name: 'pip', category: 'package-manager', files: [/(?:^|\/)requirements[^/]*\.txt$/] },
  { id: 'poetry', name: 'Poetry', category: 'package-manager', files: [named('poetry.lock')] },
  { id: 'uv', name: 'uv', category: 'package-manager', files: [named('uv.lock')] },
  { id: 'pipenv', name: 'Pipenv', category: 'package-manager', files: [named('Pipfile'), named('Pipfile.lock')] },
  { id: 'go-modules', name: 'Go modules', category: 'package-manager', files: [named('go.mod')] },
  { id: 'cargo', name: 'Cargo', category: 'package-manager', files: [named('Cargo.toml')] },
  { id: 'bundler', name: 'Bundler', category: 'package-manager', files: [named('Gemfile')] },
  { id: 'composer', name: 'Composer', category: 'package-manager', files: [named('composer.json')] },

  // ---- monorepo ----
  // Detected from the `workspaces` field of a package.json.
  { id: 'workspaces', name: 'package.json workspaces', category: 'monorepo' },
  { id: 'pnpm-workspaces', name: 'pnpm workspaces', category: 'monorepo', files: [named('pnpm-workspace.yaml')] },
  { id: 'turborepo', name: 'Turborepo', category: 'monorepo', npm: ['turbo'], files: [named('turbo.json')] },
  { id: 'nx', name: 'Nx', category: 'monorepo', npm: ['nx'], files: [named('nx.json')] },
  { id: 'lerna', name: 'Lerna', category: 'monorepo', npm: ['lerna'], files: [named('lerna.json')] },
  { id: 'rush', name: 'Rush', category: 'monorepo', files: [named('rush.json')] },

  // ---- databases ----
  { id: 'prisma', name: 'Prisma', category: 'database', npm: ['prisma', '@prisma/client'], files: [named('schema.prisma')] },
  { id: 'typeorm', name: 'TypeORM', category: 'database', npm: ['typeorm'] },
  { id: 'sequelize', name: 'Sequelize', category: 'database', npm: ['sequelize'] },
  { id: 'drizzle', name: 'Drizzle ORM', category: 'database', npm: ['drizzle-orm'] },
  { id: 'knex', name: 'Knex', category: 'database', npm: ['knex'] },
  { id: 'mongoose', name: 'Mongoose', category: 'database', npm: ['mongoose'] },
  { id: 'sqlalchemy', name: 'SQLAlchemy', category: 'database', python: ['sqlalchemy'] },
  { id: 'alembic', name: 'Alembic', category: 'database', python: ['alembic'], files: [named('alembic.ini')] },
  {
    id: 'postgresql',
    name: 'PostgreSQL',
    category: 'database',
    npm: ['pg', 'postgres'],
    python: ['psycopg', 'psycopg2', 'psycopg2-binary', 'asyncpg'],
  },
  { id: 'mysql', name: 'MySQL', category: 'database', npm: ['mysql', 'mysql2'], python: ['pymysql', 'mysqlclient'] },
  { id: 'mongodb', name: 'MongoDB', category: 'database', npm: ['mongodb'], python: ['pymongo', 'motor'] },
  { id: 'redis', name: 'Redis', category: 'database', npm: ['redis', 'ioredis'], python: ['redis'] },
  { id: 'sqlite', name: 'SQLite', category: 'database', npm: ['sqlite3', 'better-sqlite3'], python: ['aiosqlite'] },

  // ---- API ----
  {
    id: 'graphql',
    name: 'GraphQL',
    category: 'api',
    npm: ['graphql', '@apollo/server', '@apollo/client'],
    python: ['graphene', 'strawberry-graphql'],
  },
  { id: 'trpc', name: 'tRPC', category: 'api', npm: ['@trpc/server', '@trpc/client'] },
  { id: 'grpc', name: 'gRPC', category: 'api', npm: ['@grpc/grpc-js'], python: ['grpcio'] },
  { id: 'axios', name: 'Axios', category: 'api', npm: ['axios'] },
  { id: 'socket-io', name: 'Socket.IO', category: 'api', npm: ['socket.io', 'socket.io-client'] },
  { id: 'openapi', name: 'OpenAPI', category: 'api', npm: ['@nestjs/swagger', 'swagger-ui-express', 'swagger-jsdoc'] },
  { id: 'pydantic', name: 'Pydantic', category: 'api', python: ['pydantic'] },

  // ---- AI ----
  { id: 'openai', name: 'OpenAI SDK', category: 'ai', npm: ['openai'], python: ['openai'] },
  { id: 'anthropic', name: 'Anthropic SDK', category: 'ai', npm: ['@anthropic-ai/sdk'], python: ['anthropic'] },
  {
    id: 'langchain',
    name: 'LangChain',
    category: 'ai',
    npm: ['langchain', '@langchain/core'],
    python: ['langchain', 'langchain-core'],
  },
  { id: 'vercel-ai', name: 'Vercel AI SDK', category: 'ai', npm: ['ai'] },
  { id: 'mcp', name: 'Model Context Protocol', category: 'ai', npm: ['@modelcontextprotocol/sdk'], python: ['mcp'] },
  { id: 'llamaindex', name: 'LlamaIndex', category: 'ai', npm: ['llamaindex'], python: ['llama-index'] },
  { id: 'pytorch', name: 'PyTorch', category: 'ai', python: ['torch'] },
  { id: 'tensorflow', name: 'TensorFlow', category: 'ai', python: ['tensorflow'] },
  { id: 'transformers', name: 'Transformers', category: 'ai', python: ['transformers'] },
  { id: 'scikit-learn', name: 'scikit-learn', category: 'ai', python: ['scikit-learn'] },

  // ---- CI ----
  { id: 'github-actions', name: 'GitHub Actions', category: 'ci', files: [/^\.github\/workflows\/[^/]+\.ya?ml$/] },
  { id: 'gitlab-ci', name: 'GitLab CI', category: 'ci', files: [/^\.gitlab-ci\.ya?ml$/] },
  { id: 'circleci', name: 'CircleCI', category: 'ci', files: [/^\.circleci\/config\.ya?ml$/] },
  { id: 'jenkins', name: 'Jenkins', category: 'ci', files: [named('Jenkinsfile')] },
  { id: 'travis-ci', name: 'Travis CI', category: 'ci', files: [/^\.travis\.ya?ml$/] },
  { id: 'azure-pipelines', name: 'Azure Pipelines', category: 'ci', files: [/^azure-pipelines\.ya?ml$/] },

  // ---- containers ----
  { id: 'docker', name: 'Docker', category: 'container', files: [/(?:^|\/)Dockerfile(?:\.[^/]+)?$/, /(?:^|\/)[^/]+\.dockerfile$/] },
  {
    id: 'docker-compose',
    name: 'Docker Compose',
    category: 'container',
    files: [/(?:^|\/)(?:docker-)?compose(?:\.[^/]+)?\.ya?ml$/],
  },

  // ---- infrastructure ----
  { id: 'terraform', name: 'Terraform', category: 'infra', files: [/\.tf$/] },
  { id: 'helm', name: 'Helm', category: 'infra', files: [named('Chart.yaml')] },
  { id: 'vercel', name: 'Vercel', category: 'infra', files: [named('vercel.json')] },
  { id: 'netlify', name: 'Netlify', category: 'infra', files: [named('netlify.toml')] },
  { id: 'fly-io', name: 'Fly.io', category: 'infra', files: [named('fly.toml')] },
  { id: 'serverless', name: 'Serverless Framework', category: 'infra', npm: ['serverless'], files: [/(?:^|\/)serverless\.ya?ml$/] },
  { id: 'nginx', name: 'Nginx', category: 'infra', files: [named('nginx.conf')] },
  { id: 'celery', name: 'Celery', category: 'infra', python: ['celery'] },
  { id: 'uvicorn', name: 'Uvicorn', category: 'infra', python: ['uvicorn'] },
  { id: 'gunicorn', name: 'Gunicorn', category: 'infra', python: ['gunicorn'] },
];

/** Order of categories in the report. */
export const CATEGORY_ORDER: StackCategory[] = [
  'language',
  'runtime',
  'framework',
  'ui',
  'state',
  'build',
  'test',
  'lint',
  'package-manager',
  'monorepo',
  'database',
  'api',
  'ai',
  'ci',
  'container',
  'infra',
];
