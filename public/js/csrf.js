(function installCsrfProtection() {
  const token = document.querySelector('meta[name="csrf-token"]')?.content;
  if (!token) return;

  const originalFetch = window.fetch.bind(window);
  window.fetch = function csrfFetch(input, init = {}) {
    const method = String(init.method || 'GET').toUpperCase();
    const target = new URL(typeof input === 'string' ? input : input.url, window.location.href);
    if (target.origin === window.location.origin && !['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      const headers = new Headers(init.headers || (typeof input !== 'string' ? input.headers : undefined));
      headers.set('X-CSRF-Token', token);
      init = { ...init, headers };
    }
    return originalFetch(input, init);
  };

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('form').forEach((form) => {
      if (String(form.method || 'get').toLowerCase() === 'get') return;
      let input = form.querySelector('input[name="_csrf"]');
      if (!input) {
        input = document.createElement('input');
        input.type = 'hidden';
        input.name = '_csrf';
        form.appendChild(input);
      }
      input.value = token;

      if (String(form.enctype).toLowerCase() === 'multipart/form-data') {
        const action = new URL(form.action, window.location.href);
        action.searchParams.set('_csrf', token);
        form.action = action.toString();
      }
    });
  });
})();
