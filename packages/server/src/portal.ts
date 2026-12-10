/**
 * The portal on the organisation's own domain (DNK-99, ADR-011): which domain a request names,
 * the address a form is shared at, its QR code, and the script that sizes an embedded form.
 */
import QRCode from 'qrcode';

/**
 * The domain and origin the request names. Behind a trusted proxy they come from its
 * `X-Forwarded-Host` and `X-Forwarded-Proto`; otherwise from the request itself.
 */
export function publicAddress(
  url: string,
  headers: { host?: string; forwardedHost?: string; forwardedProto?: string },
  remote: string | undefined,
  trusted: string[],
): { host: string; origin: string } {
  const own = new URL(url);
  const proxied = remote !== undefined && trusted.includes(remote);
  // A proxy may list several hops; the first is what the visitor asked for.
  const first = (value: string | undefined) => value?.split(',')[0]?.trim() || undefined;
  const host = ((proxied ? first(headers.forwardedHost) : undefined) ?? headers.host ?? own.host).toLowerCase();
  const scheme = (proxied ? first(headers.forwardedProto) : undefined) ?? own.protocol.replace(':', '');
  return { host, origin: `${scheme === 'https' ? 'https' : 'http'}://${host}` };
}

/** What a domain the portal does not answer on gets: a plain page that names nothing. */
export const NOT_FOUND_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Not found</title></head>
<body style="font-family:system-ui,sans-serif;margin:3rem 1rem;max-width:40rem">
<h1>Not found</h1><p lang="en">There is no form at this address.</p>
<p lang="fr">Il n’y a pas de formulaire à cette adresse.</p></body></html>`;

/** The form's direct link, as a QR code to print on a poster or a leaflet. */
export function qrSvg(link: string): Promise<string> {
  return QRCode.toString(link, { type: 'svg', errorCorrectionLevel: 'M', margin: 2 });
}

/** The `frame-ancestors` a form's page sends: the sites listed for it, or none. */
export function frameAncestors(origins: string[]): string {
  return origins.length === 0 ? "'none'" : origins.join(' ');
}

/**
 * Loaded by a site that embeds a form: each Fieldkit iframe on the page takes the height its form
 * reports, so it never shows a scroll bar of its own. Only messages from the iframe's own window
 * and origin are read.
 */
export const EMBED_SCRIPT = `(function () {
  window.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || data.type !== 'fieldkit:height' || typeof data.height !== 'number') return;
    var frames = document.querySelectorAll('iframe[data-fieldkit]');
    for (var i = 0; i < frames.length; i += 1) {
      var frame = frames[i];
      if (frame.contentWindow === event.source && new URL(frame.src).origin === event.origin) {
        frame.style.height = Math.ceil(data.height) + 'px';
      }
    }
  });
})();
`;
