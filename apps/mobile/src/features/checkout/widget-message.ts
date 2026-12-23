import { ShippingSelection, type ShippingMethod } from '@solecheck/contracts';
import { z } from 'zod';
import { readPacketaKey } from '../../api/config';
import type { PickupPoint } from '../../state/checkout';

/**
 * The page in the WebView is ours and only carries the carrier's official
 * widget in a frame. It has a name of its own that no server can ever have
 * (`.invalid`, RFC 2606), so its messages cannot be mistaken for a website's.
 */
export const PAGE_ORIGIN = 'https://pickup.solecheck.invalid';

export type PickupWidget = { origin: string; url: string };

/** Pick-up points and boxes of Packeta itself in the Czech Republic, as `Packeta.Widget.pick` writes them. */
const PACKETA_VENDORS = 'cz,,,,,|cz,zbox,,,,';

function packetaWidget(key: string): PickupWidget {
  const options = { apiKey: key, version: '6', country: 'cz', language: 'cs', vendors: PACKETA_VENDORS };
  const query = Object.entries(options).map(([name, value]) => `&${name}=${encodeURIComponent(value)}`);
  return {
    origin: 'https://widget.packeta.com',
    url: `https://widget.packeta.com/v6/#/?${query.join('')}`,
  };
}

/** From the implementation manual of Balíkovna; it needs no key. Without `skipLocation` it asks for the position at once. */
const BALIKOVNA: PickupWidget = {
  origin: 'https://b2c.cpost.cz',
  url: 'https://b2c.cpost.cz/locations/?type=BALIKOVNY&skipLocation=true',
};

/**
 * The official widget of a carrier, or null when the point has to be typed in
 * (D2-5): PPL loads its widget only on a domain registered to a key, which an
 * app does not have, and Zásilkovna needs a key.
 */
export function widgetOf(method: ShippingMethod, packetaKey: string | null = readPacketaKey()) {
  if (method === 'balikovna') return BALIKOVNA;
  if (method === 'zasilkovna' && packetaKey !== null) return packetaWidget(packetaKey);
  return null;
}

/** For a script inside HTML: `<` could end it. */
const literal = (value: string) => JSON.stringify(value).replaceAll('<', '\\u003c');

/** Listens before the frame starts loading, and only to the frame: any other sender is ignored. */
export function widgetPage({ origin, url }: PickupWidget): string {
  return `<!doctype html>
<html lang="cs">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy"
  content="default-src 'none'; frame-src ${origin}; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>html, body, iframe { margin: 0; border: 0; width: 100%; height: 100%; display: block; }</style>
</head>
<body>
<iframe id="widget" title="Výběr výdejního místa"></iframe>
<script>
var frame = document.getElementById('widget');
function tell(message) { window.ReactNativeWebView.postMessage(JSON.stringify(message)); }
frame.addEventListener('load', function () { tell({ type: 'loaded' }); });
window.addEventListener('message', function (event) {
  if (event.origin !== ${literal(origin)} || event.source !== frame.contentWindow) return;
  tell({ type: 'widget', data: event.data });
});
frame.src = ${literal(url)};
</script>
</body>
</html>`;
}

const isWithin = (origin: string, url: string) => url === origin || url.startsWith(`${origin}/`);

/** Our page and the widget in it; whatever else is asked for does not open. */
export function mayNavigate(widget: PickupWidget, url: string): boolean {
  return (
    url === 'about:blank' ||
    url === 'about:srcdoc' ||
    isWithin(PAGE_ORIGIN, url) ||
    isWithin(widget.origin, url)
  );
}

const PageMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('loaded') }),
  z.object({ type: z.literal('widget'), data: z.unknown() }),
]);

const PointId = z.union([z.string(), z.number()]).transform(String);
const Part = z.string().nullish();

/** `null` closes the widget without a choice (`Packeta.Widget.pick`). */
const PacketaMessage = z.object({
  packetaWidgetMessage: z.literal(true),
  packetaPoint: z.object({ id: PointId, name: z.string(), formatedValue: Part, nameStreet: Part }).nullish(),
});
const BalikovnaMessage = z.object({
  message: z.literal('pickerResult'),
  point: z.object({ id: PointId, name: z.string(), address: z.string() }),
});

export type WidgetMessage = { type: 'loaded' } | { type: 'closed' } | { type: 'picked'; point: PickupPoint };

const Point = ShippingSelection.pick({ pointId: true, pointLabel: true });

/** What goes into the orders, by the rules of the server; a widget may write longer texts or break lines. */
function picked(id: string, label: string): WidgetMessage | null {
  const pointLabel = label.replaceAll(/[\p{Cc}\s]+/gu, ' ').slice(0, 300);
  const point = Point.safeParse({ pointId: id, pointLabel });
  return point.success ? { type: 'picked', point: point.data } : null;
}

function fromPacketa(data: unknown): WidgetMessage | null {
  const message = PacketaMessage.safeParse(data);
  if (!message.success) return null;
  const point = message.data.packetaPoint;
  if (!point) return { type: 'closed' };
  return picked(point.id, point.formatedValue ?? point.nameStreet ?? point.name);
}

function fromBalikovna(data: unknown): WidgetMessage | null {
  const message = BalikovnaMessage.safeParse(data);
  if (!message.success) return null;
  const { id, name, address } = message.data.point;
  return picked(id, `${name}, ${address}`);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** A message of the page, or null for anything that did not come from it or makes no sense. */
export function readWidgetMessage(
  method: ShippingMethod,
  { url, data }: { url: string; data: string },
): WidgetMessage | null {
  if (!isWithin(PAGE_ORIGIN, url)) return null;
  const page = PageMessage.safeParse(parseJson(data));
  if (!page.success) return null;
  if (page.data.type === 'loaded') return { type: 'loaded' };
  const { data: sent } = page.data;
  // Packeta may send its message as text.
  const message = typeof sent === 'string' ? parseJson(sent) : sent;
  return method === 'balikovna' ? fromBalikovna(message) : fromPacketa(message);
}
