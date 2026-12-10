/**
 * The portal's addresses (DNK-99): `/` lists the forms, `/f/<key>` is a form's own page, the
 * direct link shared on posters and in the QR code. `?embed` shows a form inside another site.
 */
export type Route = { kind: 'portal' } | { kind: 'form'; key: string };

export function routeOf(path: string): Route {
  const match = /^\/f\/([a-z0-9-]+)\/?$/.exec(path);
  return match?.[1] === undefined ? { kind: 'portal' } : { kind: 'form', key: match[1] };
}

export function pathOf(route: Route): string {
  return route.kind === 'form' ? `/f/${route.key}` : '/';
}

/** Whether the page is shown inside another site's iframe. */
export function embedded(search: string): boolean {
  return new URLSearchParams(search).has('embed');
}

/**
 * Inside an iframe, tells the embedding page how tall the form is each time it changes, so the
 * iframe never scrolls on its own (`/embed.js` on the embedding site reads it).
 */
export function reportHeight(target: Window, element: HTMLElement): () => void {
  const send = () => {
    target.postMessage({ type: 'fieldkit:height', height: element.scrollHeight }, '*');
  };
  const observer = new ResizeObserver(send);
  observer.observe(element);
  send();
  return () => {
    observer.disconnect();
  };
}
