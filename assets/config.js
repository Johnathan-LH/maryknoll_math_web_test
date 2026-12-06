/* Classroom Live Tracker V0.1 — Runtime Configuration
 * mode: "demo" (local browser simulation), "http" (GitHub Pages -> GAS Student Web App), or "gas" (GAS HtmlService)
 * studentEndpoint is a public anonymous student Web App URL (never put secrets or teacher URLs here).
 */
(function (global) {
  var loc = global.location || { hostname: '', search: '' };
  var host = loc.hostname || '';
  var isLocal = host === '127.0.0.1' || host === 'localhost' || host === '';
  var params = typeof URLSearchParams !== 'undefined' ? new URLSearchParams(loc.search || '') : null;
  var queryMode = params ? params.get('mode') : null;

  var resolvedMode = isLocal ? 'demo' : 'http';
  if (queryMode === 'demo' || queryMode === 'http' || queryMode === 'gas') {
    resolvedMode = queryMode;
  }

  global.CLT_CONFIG = {
    mode: resolvedMode,
    studentEndpoint: 'https://script.google.com/macros/s/AKfycbyvKyuqjKMfUbGNB_hHm-7vJBHEbvJf7DeBCNuWvF-MV1c2qzB0SAwh_ZXHKO_GGeh9mg/exec',
    studentSiteBase: 'https://johnathan-lh.github.io/maryknoll_math_web_test'
  };
})(typeof window !== 'undefined' ? window : globalThis);
