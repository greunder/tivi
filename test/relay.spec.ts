import {createRelay, parseHeaders} from '../src/relay';

class FakeRequest {
  static last: FakeRequest;
  status = 0;
  response: unknown;
  responseText = '';
  responseURL = '';
  responseType = '';
  timeout = 0;
  sent: Record<string, string> = {};
  aborted = false;
  onload = () => {};
  onerror = () => {};
  ontimeout = () => {};
  constructor() {
    FakeRequest.last = this;
  }
  open() {}
  send() {}
  setRequestHeader(name: string, value: string) {
    this.sent[name] = value;
  }
  getAllResponseHeaders() {
    return 'Content-Type: text/plain\r\nX-Odd: é\r\nbad header: 1\r\n';
  }
  abort() {
    this.aborted = true;
    this.onerror();
  }
}

type Call = [number, string, any, number];
let calls: Call[];
const exit = jest.fn();

function relay() {
  calls = [];
  const page = {
    __vegaReply: (...args: Call) => {
      calls.push(args);
    },
  };
  // Runs the injected script the way the page does.
  // eslint-disable-next-line no-new-func
  return createRelay((script) => new Function('window', script)(page), {
    exit,
    play: jest.fn(),
    command: jest.fn(),
  });
}
const ask = (extra = {}) =>
  JSON.stringify({
    type: 'fetch',
    id: 7,
    url: 'http://tv.example/list.m3u',
    method: 'GET',
    headers: {accept: '*/*'},
    binary: false,
    ...extra,
  });

beforeEach(() => {
  exit.mockClear();
  // eslint-disable-next-line no-undef
  (globalThis as any).XMLHttpRequest = FakeRequest;
});

test('returns a long text in ordered chunks', () => {
  relay().receive(ask());
  const text = 'é"\\\u2028\n🎬'.repeat(60000);
  FakeRequest.last.status = 200;
  FakeRequest.last.responseText = text;
  FakeRequest.last.onload();
  const [ack, head, ...parts] = calls;
  expect(ack).toEqual([7, 'ack', null, 0]);
  expect(head[1]).toBe('head');
  expect(head[2]).toMatchObject({status: 200, chunks: parts.length});
  expect(parts.length).toBeGreaterThan(1);
  expect(parts.map((part) => part[2]).join('')).toBe(text);
  expect(FakeRequest.last.sent).toEqual({accept: '*/*'});
});

test('returns video data as base64', () => {
  relay().receive(ask({binary: true}));
  FakeRequest.last.status = 200;
  FakeRequest.last.response = new Uint8Array([0, 255, 71, 64]).buffer;
  FakeRequest.last.onload();
  expect(FakeRequest.last.responseType).toBe('arraybuffer');
  expect(calls[2][2]).toBe('AP9HQA==');
});

test('reports network errors once', () => {
  relay().receive(ask());
  FakeRequest.last.onerror();
  FakeRequest.last.ontimeout();
  expect(calls).toEqual([
    [7, 'ack', null, 0],
    [7, 'error', 'network', 0],
  ]);
});

test('a cancelled request stays silent', () => {
  const r = relay();
  r.receive(ask());
  r.receive('{"type":"cancel","id":7}');
  expect(FakeRequest.last.aborted).toBe(true);
  expect(calls).toEqual([[7, 'ack', null, 0]]);
});

test('only sends web requests and ignores unreadable messages', () => {
  const r = relay();
  r.receive(ask({url: 'file:///data/secret'}));
  r.receive('not json');
  expect(calls).toEqual([[7, 'error', null, 0]]);
});

test('exits when the page asks', () => {
  relay().receive('{"type":"exit"}');
  expect(exit).toHaveBeenCalledTimes(1);
});

test('keeps only headers a page can use', () => {
  expect(parseHeaders('A-B: x: y\nbad header: 1\nX-Odd: é1')).toEqual({
    'a-b': 'x: y',
    'x-odd': '1',
  });
});
