import type { LanguageAdapter } from '../adapter';
import { extractJsImports } from './extract';
import { JsResolver } from './resolve';

const HANDLED = /\.(?:[cm]?[jt]s|[jt]sx|vue)$/i;

export const jsAdapter: LanguageAdapter = {
  id: 'js-ts-vue',
  label: 'JavaScript, TypeScript, Vue',
  handles: (relativePath) => HANDLED.test(relativePath),
  async prepare(snapshot) {
    const resolver = await JsResolver.create(snapshot);
    return {
      extract: extractJsImports,
      resolve: (fromPath, specifier) => resolver.resolve(fromPath, specifier),
    };
  },
};
