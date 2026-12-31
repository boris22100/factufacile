let csrfToken = '';

export const setCsrfToken = (token: string) => { csrfToken = token; };

export const apiFetch = async (input: RequestInfo | URL, options: RequestInit = {}) => {
  const method = (options.method ?? 'GET').toUpperCase();
  const headers = new Headers(options.headers);
  if (typeof options.body === 'string' && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && csrfToken) headers.set('X-CSRF-Token', csrfToken);
  const response = await fetch(input, { ...options, headers, credentials: 'same-origin' });
  if (response.status === 401 && !String(input).includes('/api/auth/') && typeof window !== 'undefined') window.dispatchEvent(new Event('factufacile:unauthorized'));
  return response;
};
