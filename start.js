// Temporary GitHub-only public edition. No database, authentication or analytics calls.
const base = new URL('./', import.meta.url);
window.OitanBackend = {
  readOnly: true,
  validImage(value) {
    if (typeof value !== 'string' || !value) return false;
    try {
      const url = new URL(value, base);
      return url.origin === base.origin && url.pathname.startsWith(base.pathname) &&
        /^(material|thumb)-[a-f0-9-]{36}\.webp$/.test(url.pathname.slice(base.pathname.length)) && !url.search && !url.hash;
    } catch { return false; }
  },
  async request(path, options = {}) {
    if ((options.method || 'GET') !== 'GET') throw new Error('現在は閲覧・コピー専用です。');
    if (path === '/api/session') return {signedIn:false,isAdmin:false};
    if (path !== '/api/items') throw new Error('対応していない操作です。');
    const response = await fetch(new URL('materials.json?v=20261206-static', base));
    if (!response.ok) throw new Error('素材を読み込めませんでした。ページを再読み込みしてください。');
    const result = await response.json();
    if (!Array.isArray(result.items)) throw new Error('素材データの形式を確認してください。');
    return result;
  },
  async login() { throw new Error('現在は閲覧・コピー専用です。'); },
  async logout() {}
};
await import('./vault.js?v=20261206-static');
