import { RequestError } from '../../auth/accounts.js';
import { extractText } from './knowledge.js';

export const providerIds = ['gmail', 'outlook', 'google-drive', 'onedrive', 'google-calendar'] as const;
export type ProviderId = typeof providerIds[number];
const google = {
  authorizer: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  identity: 'https://openidconnect.googleapis.com/v1/userinfo',
};
const microsoft = {
  authorizer: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
  token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
  identity: 'https://graph.microsoft.com/oidc/userinfo',
};
const providers = {
  gmail: { ...google, family: 'google', scope: 'https://www.googleapis.com/auth/gmail.readonly' },
  'google-drive': { ...google, family: 'google', scope: 'https://www.googleapis.com/auth/drive.readonly' },
  'google-calendar': { ...google, family: 'google', scope: 'https://www.googleapis.com/auth/calendar.events.readonly' },
  outlook: { ...microsoft, family: 'microsoft', scope: 'https://graph.microsoft.com/Mail.Read' },
  onedrive: { ...microsoft, family: 'microsoft', scope: 'https://graph.microsoft.com/Files.Read' },
} as const;

export function providerConfig(provider: ProviderId) {
  const spec = providers[provider];
  const prefix = spec.family === 'google' ? 'GOOGLE' : 'MICROSOFT';
  const clientId = process.env[prefix + '_OAUTH_CLIENT_ID'];
  const secret = process.env[prefix + '_OAUTH_CLIENT_SECRET'];
  const redirect = process.env.INSIGHTAI_OAUTH_ORIGIN;
  if (!clientId || !secret || !redirect) throw new RequestError(503, 'Configure the provider OAuth application and local OAuth origin.');
  let origin: URL;
  try { origin = new URL(redirect); } catch { throw new RequestError(503, 'Invalid local OAuth origin.'); }
  if (origin.origin !== redirect || !['http:', 'https:'].includes(origin.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname) || origin.username || origin.password) {
    throw new RequestError(503, 'Configure a loopback OAuth origin without a trailing slash.');
  }
  return { ...spec, clientId, secret, redirectUri: origin.origin + '/api/integrations/' + provider + '/callback',
    scopes: ['openid', 'email', spec.scope, ...(spec.family === 'microsoft' ? ['offline_access'] : [])].join(' ') };
}

export function authorizationUrl(provider: ProviderId, state: string, challenge: string) {
  const cfg = providerConfig(provider);
  const url = new URL(cfg.authorizer);
  url.search = new URLSearchParams({
    response_type: 'code', client_id: cfg.clientId, redirect_uri: cfg.redirectUri, scope: cfg.scopes,
    code_challenge: challenge, code_challenge_method: 'S256', state,
    ...(cfg.family === 'google' ? { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false' } : { prompt: 'select_account' }),
  }).toString();
  return url.toString();
}

const API_BYTES = 2 * 1024 ** 2;
async function responseText(response: Response) {
  if (!response.ok) {
    if (response.status === 429) throw new RequestError(429, 'The provider rate limit was reached. Wait before synchronizing again.');
    if (response.status === 401 || response.status === 400) throw new RequestError(409, 'The provider rejected access. Reconnect the account or check resource permissions.');
    throw new RequestError(502, 'The provider could not complete the request.');
  }
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > API_BYTES) throw new RequestError(413, 'Provider response exceeded the local size limit.');
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

async function request(url: string, options: RequestInit, fetchImpl: typeof fetch) {
  try {
    return await responseText(await fetchImpl(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(8000) }));
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(502, 'Provider is unreachable. Check connectivity and try again.');
  }
}

async function oneDriveText(id: string, name: string, headers: HeadersInit, fetchImpl: typeof fetch) {
  if (!/\.(txt|pdf|docx)$/i.test(name)) return '';
  const redirect = await fetchImpl('https://graph.microsoft.com/v1.0/me/drive/items/' + idPath(id) + '/content', {
    headers, redirect: 'manual', signal: AbortSignal.timeout(8000),
  });
  if (redirect.status === 429) await responseText(redirect);
  if (redirect.status !== 302) return '';
  const location = new URL(redirect.headers.get('location') ?? 'https://example.invalid');
  if (location.protocol !== 'https:' || location.username || location.password || location.port ||
      !/(?:^|\.)(?:sharepoint\.com|1drv\.com|storage\.live\.com)$/i.test(location.hostname)) return '';
  const response = await fetchImpl(location.toString(), { redirect: 'error', signal: AbortSignal.timeout(8000) });
  if (!response.ok) {
    if (response.status === 429) await responseText(response);
    return '';
  }
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > API_BYTES) return '';
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  try { return await extractText(name, Buffer.concat(chunks)); } catch { return ''; }
}

interface OAuthTokens { access_token: string; refresh_token?: string }
export async function exchangeToken(provider: ProviderId, input: URLSearchParams, fetchImpl: typeof fetch = fetch): Promise<OAuthTokens> {
  const cfg = providerConfig(provider);
  input.set('client_id', cfg.clientId);
  input.set('client_secret', cfg.secret);
  const payload = JSON.parse(await request(cfg.token, { method: 'POST', body: input }, fetchImpl));
  if (typeof payload.access_token !== 'string' || payload.access_token.length > 8000) throw new RequestError(502, 'Invalid provider token response.');
  return { access_token: payload.access_token, refresh_token: typeof payload.refresh_token === 'string' && payload.refresh_token.length <= 8000 ? payload.refresh_token : undefined };
}

export async function providerIdentity(provider: ProviderId, token: string, fetchImpl: typeof fetch = fetch) {
  const cfg = providerConfig(provider);
  const identity = JSON.parse(await request(cfg.identity, { headers: { Authorization: 'Bearer ' + token } }, fetchImpl));
  if (typeof identity.sub !== 'string' || !identity.sub || identity.sub.length > 400) throw new RequestError(502, 'Provider account identity is unavailable.');
  return { subject: identity.sub, name: String(identity.email ?? identity.preferred_username ?? identity.name ?? 'Connected account').slice(0, 160) };
}

export async function revokeGoogle(provider: ProviderId, token: string, fetchImpl: typeof fetch = fetch) {
  if (providers[provider].family !== 'google') return false;
  await request('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token }) }, fetchImpl);
  return true;
}

interface ProviderRecord { id: string; title: string; text: string; modified: string; link?: string }
const graph = 'https://graph.microsoft.com/v1.0/me';
const maxRows = 24;
const string = (value: unknown, limit = 3500) => typeof value === 'string' ? value.slice(0, limit) : '';
const idPath = (value: string) => encodeURIComponent(value).replace(/\./g, '%2E');

function trustedLink(value: unknown, hosts: string[]) {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' && !url.username && !url.password && hosts.includes(url.hostname) ? url.toString() : undefined;
  } catch { return undefined; }
}

export async function syncRecords(provider: ProviderId, token: string, resource: string, fetchImpl: typeof fetch = fetch): Promise<ProviderRecord[]> {
  const headers = { Authorization: 'Bearer ' + token, Prefer: 'outlook.body-content-type="text"' };
  const query = (base: string, params: Record<string, string>) => base + '?' + new URLSearchParams(params);
  const json = async (url: string) => JSON.parse(await request(url, { headers }, fetchImpl));
  const output: ProviderRecord[] = [];
  const add = (id: unknown, title: unknown, text: unknown, modified: unknown, link?: string) => {
    const key = string(id, 400);
    const body = string(text);
    if (key && body.trim() && !output.some((item) => item.id === key)) {
      output.push({ id: key, title: string(title, 200) || 'Untitled', text: body, modified: string(modified, 60), link });
    }
  };
  if (provider === 'gmail') {
    const base = 'https://gmail.googleapis.com/gmail/v1/users/me';
    let page = '';
    for (let round = 0; round < 3 && output.length < maxRows; round++) {
      const listing = await json(query(base + '/threads', { maxResults: '8', ...(resource ? { labelIds: resource } : {}), ...(page ? { pageToken: page } : {}) }));
      for (const thread of (listing.threads ?? []).slice(0, 8)) {
        const threadId = string(thread.id, 400);
        if (!threadId) continue;
        const threadData = await json(query(base + '/threads/' + idPath(threadId), { format: 'metadata', metadataHeaders: 'Subject' }));
        const messages = (threadData.messages ?? []).slice(-12);
        const subject = messages.at(-1)?.payload?.headers?.find((header: { name?: string }) => header.name?.toLowerCase() === 'subject')?.value;
        add(threadId, subject, messages.map((message: { snippet?: string }) => string(message.snippet, 400)).join('\n'), '',
          'https://mail.google.com/mail/u/0/#all/' + idPath(threadId));
      }
      page = string(listing.nextPageToken, 2000);
      if (!page) break;
    }
  }
  if (provider === 'google-calendar') {
    const base = 'https://www.googleapis.com/calendar/v3/calendars/' + idPath(resource || 'primary') + '/events';
    let page = '';
    for (let round = 0; round < 3 && output.length < maxRows; round++) {
      const listing = await json(query(base, { maxResults: '8', singleEvents: 'true', orderBy: 'startTime',
        timeMin: new Date(Date.now() - 30 * 86400000).toISOString(), timeMax: new Date(Date.now() + 90 * 86400000).toISOString(), ...(page ? { pageToken: page } : {}) }));
      for (const event of listing.items ?? []) {
        if (event.status === 'cancelled') continue;
        add(event.id, event.summary, [event.start?.dateTime ?? event.start?.date, event.end?.dateTime ?? event.end?.date, event.location, event.description].filter(Boolean).join('\n'),
          event.updated, trustedLink(event.htmlLink, ['calendar.google.com', 'www.google.com']));
      }
      page = string(listing.nextPageToken, 2000);
      if (!page) break;
    }
  }
  if (provider === 'google-drive') {
    if (resource && !/^[\w-]{1,128}$/.test(resource)) throw new RequestError(400, 'Enter a valid Google Drive folder ID.');
    const base = 'https://www.googleapis.com/drive/v3/files';
    const parent = resource ? " and '" + resource + "' in parents" : '';
    let page = '';
    for (let round = 0; round < 3 && output.length < maxRows; round++) {
      const listing = await json(query(base, { q: "trashed = false and (mimeType = 'text/plain' or mimeType = 'application/vnd.google-apps.document')" + parent,
        pageSize: '8', fields: 'nextPageToken,files(id,name,mimeType,modifiedTime,webViewLink,size)', orderBy: 'modifiedTime desc', ...(page ? { pageToken: page } : {}) }));
      for (const file of (listing.files ?? []).slice(0, 8)) {
        if (!file.id || Number(file.size ?? 0) > API_BYTES) continue;
        const path = base + '/' + idPath(string(file.id, 400));
        const url = file.mimeType === 'text/plain' ? query(path, { alt: 'media' }) : query(path + '/export', { mimeType: 'text/plain' });
        try { add(file.id, file.name, await request(url, { headers }, fetchImpl), file.modifiedTime, trustedLink(file.webViewLink, ['drive.google.com', 'docs.google.com'])); }
        catch (error) { if (!(error instanceof RequestError) || error.status !== 413) throw error; }
      }
      page = string(listing.nextPageToken, 2000);
      if (!page) break;
    }
  }
  if (provider === 'outlook' || provider === 'onedrive') {
    const base = provider === 'outlook'
      ? graph + (resource ? '/mailFolders/' + idPath(resource) : '') + '/messages'
      : graph + (resource ? '/drive/items/' + idPath(resource) : '/drive/root') + '/children';
    let next: string | undefined = query(base, provider === 'outlook'
      ? { $top: '8', $select: 'id,subject,bodyPreview,receivedDateTime,webLink', $orderby: 'receivedDateTime desc' }
      : { $top: '8', $select: 'id,name,description,webUrl,lastModifiedDateTime,file,size' });
    for (let round = 0; next && round < 3 && output.length < maxRows; round++) {
      const listing = await json(next);
      for (const item of listing.value ?? []) {
        if (provider === 'outlook') add(item.id, item.subject, item.bodyPreview, item.receivedDateTime, trustedLink(item.webLink, ['outlook.office.com', 'outlook.live.com', 'outlook.office365.com']));
        else if (item.file) {
          const name = string(item.name, 200);
          const text = item.id && Number(item.size ?? 0) <= API_BYTES
            ? await oneDriveText(string(item.id, 400), name, headers, fetchImpl)
            : '';
          add(item.id, item.name, [item.name, item.description, item.file.mimeType, text].filter(Boolean).join('\n'),
            item.lastModifiedDateTime, trustedLink(item.webUrl, ['onedrive.live.com', '1drv.ms']));
        }
      }
      const link = trustedLink(listing['@odata.nextLink'], ['graph.microsoft.com']);
      next = link && new URL(link).pathname.startsWith('/v1.0/') ? link : undefined;
    }
  }
  return output.slice(0, maxRows);
}
