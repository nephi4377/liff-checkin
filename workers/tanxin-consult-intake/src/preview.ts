import { formCss, formHtml, formJs } from './preview-bundled';

export function handlePreviewRequest(request: Request, env: Env): Response | null {
  if (!env.AGENT_TEST_MODE || env.AGENT_TEST_MODE !== '1') {
    return null;
  }

  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';

  const isPreviewPath =
    path === '/preview' || path === '/preview/consult-form.css' || path === '/preview/consult-form.js';
  if (!isPreviewPath) {
    return null;
  }

  if (request.method !== 'GET') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const apiBase = `${url.protocol}//${url.host}`;

  if (path === '/preview') {
    const html = formHtml
      .replace(/apiBaseUrl:\s*'[^']*'/, `apiBaseUrl: '${apiBase}'`)
      .replace(/turnstileSiteKey:\s*'[^']*'/, `turnstileSiteKey: 'REPLACE_WITH_TURNSTILE_SITE_KEY'`)
      .replace('href="consult-form.css"', 'href="/preview/consult-form.css"')
      .replace('src="consult-form.js"', 'src="/preview/consult-form.js"');
    return new Response(html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }

  if (path === '/preview/consult-form.css') {
    return new Response(formCss, {
      headers: { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  if (path === '/preview/consult-form.js') {
    return new Response(formJs, {
      headers: { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  return new Response('Not Found', { status: 404 });
}