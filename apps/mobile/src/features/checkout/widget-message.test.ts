import { describe, expect, it } from '@jest/globals';
import { mayNavigate, PAGE_ORIGIN, readWidgetMessage, widgetOf, widgetPage } from './widget-message';

const KEY = 'abcdef0123456789';
const PAGE = `${PAGE_ORIGIN}/`;
const sent = (data: unknown, url = PAGE) => ({ url, data: JSON.stringify({ type: 'widget', data }) });

const PACKETA_POINT = {
  id: 9_953,
  name: 'Z-BOX Praha 6',
  nameStreet: 'Z-BOX Praha 6, Evropská 120',
  formatedValue: 'Z-BOX Praha 6, Evropská 120, 160 00 Praha',
  city: 'Praha',
};
const packeta = (point: unknown) => ({ packetaWidgetMessage: true, packetaPoint: point });

/** The example of the implementation manual of Balíkovna, shortened. */
const BALIKOVNA_MESSAGE = {
  message: 'pickerResult',
  id: 123,
  point: {
    id: 123,
    type: 'BALIKOVNY',
    zip: '10000',
    address: 'Černokostelecká 2020/20, Strašnice, 10000, Praha',
    name: 'Praha 10',
  },
};

describe('which widget a carrier has', () => {
  it('is the official one, or none: then the point is typed in', () => {
    expect(widgetOf('zasilkovna', KEY)?.origin).toBe('https://widget.packeta.com');
    expect(widgetOf('zasilkovna', KEY)?.url).toContain(`&apiKey=${KEY}&`);
    expect(widgetOf('zasilkovna', null)).toBeNull();
    expect(widgetOf('balikovna', null)?.url).toMatch(
      /^https:\/\/b2c\.cpost\.cz\/locations\/\?type=BALIKOVNY/,
    );
    expect(widgetOf('ppl', KEY)).toBeNull();
  });
});

describe('the page around the widget', () => {
  const widget = widgetOf('zasilkovna', KEY);
  if (!widget) throw new Error('no widget');

  it('lets in only the frame of the widget, and only messages from it', () => {
    const page = widgetPage(widget);
    expect(page).toContain(`frame-src ${widget.origin};`);
    expect(page).toContain(`event.origin !== "${widget.origin}" || event.source !== frame.contentWindow`);
  });

  it('cannot be broken out of by an address', () => {
    const page = widgetPage({ ...widget, url: 'https://widget.packeta.com/</script><script>alert(1)' });
    expect(page).not.toContain('</script><script>alert(1)');
  });

  it.each([
    [PAGE, true],
    ['about:blank', true],
    ['https://widget.packeta.com/v6/#/?x', true],
    ['https://widget.packeta.com.evil.example/', false],
    ['https://pickup.solecheck.invalid.evil.example/', false],
    ['http://widget.packeta.com/', false],
    ['https://b2c.cpost.cz/locations/', false],
    ['https://example.com/', false],
    ['intent://scan/#Intent;end', false],
    ['tel:123', false],
    ['market://details?id=x', false],
    ['javascript:alert(1)', false],
    ['data:text/html,x', false],
  ])('%s may open: %s', (url, expected) => {
    expect(mayNavigate(widget, url)).toBe(expected);
  });
});

describe('a message of the page', () => {
  it('says that the widget is there', () => {
    const data = JSON.stringify({ type: 'loaded' });
    expect(readWidgetMessage('zasilkovna', { url: PAGE, data })).toEqual({ type: 'loaded' });
  });

  it('brings a point of Zásilkovna, also as text', () => {
    const point = { pointId: '9953', pointLabel: PACKETA_POINT.formatedValue };
    for (const data of [packeta(PACKETA_POINT), JSON.stringify(packeta(PACKETA_POINT))]) {
      expect(readWidgetMessage('zasilkovna', sent(data))).toEqual({ type: 'picked', point });
    }
  });

  it('is closed without a choice', () => {
    expect(readWidgetMessage('zasilkovna', sent(packeta(null)))).toEqual({ type: 'closed' });
  });

  it('brings a point of Balíkovna', () => {
    expect(readWidgetMessage('balikovna', sent(BALIKOVNA_MESSAGE))).toEqual({
      type: 'picked',
      point: { pointId: '123', pointLabel: 'Praha 10, Černokostelecká 2020/20, Strašnice, 10000, Praha' },
    });
  });

  it('is cut to what the server takes, on one line', () => {
    const long = packeta({ ...PACKETA_POINT, formatedValue: `Z-BOX\n\tPraha ${'x'.repeat(400)}` });
    const message = readWidgetMessage('zasilkovna', sent(long));
    if (message?.type !== 'picked') throw new Error('not picked');
    expect(message.point.pointLabel).toHaveLength(300);
    expect(message.point.pointLabel).toMatch(/^Z-BOX Praha x/);
  });

  it.each([
    ['another page', sent(packeta(PACKETA_POINT), 'https://widget.packeta.com/v6/')],
    ['a page with a similar name', sent(packeta(PACKETA_POINT), `${PAGE_ORIGIN}.evil.example/`)],
    ['no page', sent(packeta(PACKETA_POINT), 'about:blank')],
    ['the other carrier', sent(BALIKOVNA_MESSAGE)],
    ['a point without a name', sent(packeta({ id: 1 }))],
    ['a point with an endless id', sent(packeta({ ...PACKETA_POINT, id: 'x'.repeat(65) }))],
    ['something else of the widget', sent({ packetaWidgetMessage: false, packetaPoint: PACKETA_POINT })],
    ['no JSON', { url: PAGE, data: 'nonsense' }],
    ['an unknown kind', { url: PAGE, data: JSON.stringify({ type: 'token' }) }],
  ])('is ignored from %s', (_name, message) => {
    expect(readWidgetMessage('zasilkovna', message)).toBeNull();
  });
});
