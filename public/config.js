// Configure your Cloudflare Worker API URL here before deploying frontend to Render!
window.API_BASE_URL =
  window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
    ? ''
    : 'https://rusharena.videoportal2027.workers.dev';

window.apiUrl = (path) => `${(window.API_BASE_URL || '').replace(/\/$/, '')}${path}`;
