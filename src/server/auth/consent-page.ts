import type { CredentialField } from '../definition.js';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const STYLE = `body{font-family:system-ui,sans-serif;max-width:28rem;margin:2rem auto;padding:0 1rem}
label{display:block;margin:1rem 0 .25rem}input:not([type=checkbox]),select{width:100%;box-sizing:border-box;padding:.5rem}
.check{display:flex;gap:.5rem;margin:.5rem 0}button{margin-top:1.5rem;padding:.5rem 1.5rem}
.error{color:#b00020}code{word-break:break-all}`;

function page(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title><style>${STYLE}</style></head><body>${body}</body></html>`;
}

export function renderErrorPage(message: string): string {
  return page('Authorization failed', `<h1>Authorization failed</h1><p>${escapeHtml(message)}</p>`);
}

function credentialInput(name: string, field: CredentialField): string {
  if (field.options !== undefined) {
    const choices = field.options.map((value) => `<option>${escapeHtml(value)}</option>`).join('');
    return `<select id="${name}" name="credential.${name}">${choices}</select>`;
  }
  return `<input id="${name}" name="credential.${name}" type="${field.secret ? 'password' : 'text'}" autocomplete="off">`;
}

export function renderConsentPage(options: {
  title: string;
  action: string;
  clientName: string;
  redirectUri: string;
  hidden: Record<string, string>;
  credentialFields: Record<string, CredentialField>;
  askPassword: boolean;
  scopes: string[];
  checkedScopes: string[];
  error?: string;
}): string {
  const hidden = Object.entries(options.hidden)
    .map(([name, value]) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`)
    .join('');
  const credentials = Object.entries(options.credentialFields)
    .map(
      ([name, field]) =>
        `<label for="${name}">${escapeHtml(field.label)}</label>` + credentialInput(name, field),
    )
    .join('');
  const scopes = options.scopes
    .map(
      (scope) =>
        `<label class="check"><input type="checkbox" name="grant" value="${escapeHtml(scope)}"` +
        `${options.checkedScopes.includes(scope) ? ' checked' : ''}>${escapeHtml(scope)}</label>`,
    )
    .join('');
  const error =
    options.error === undefined ? '' : `<p class="error">${escapeHtml(options.error)}</p>`;

  const password = options.askPassword
    ? `<label for="master-secret">Access password of this server</label>
<input id="master-secret" name="master_secret" type="password" required autocomplete="current-password">
`
    : '';

  return page(
    `Connect ${options.title}`,
    `<h1>Connect ${escapeHtml(options.title)}</h1>
<p><strong>${escapeHtml(options.clientName)}</strong> requests access. You will be sent back to
<code>${escapeHtml(new URL(options.redirectUri).host)}</code>. Continue only if you started this.</p>
${error}<form method="post" action="${escapeHtml(options.action)}">${hidden}
${password}${credentials}<fieldset><legend>Permissions</legend>${scopes}</fieldset>
<button type="submit">Allow access</button></form>`,
  );
}
