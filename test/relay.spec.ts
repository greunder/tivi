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
  readyState = 0;
  onreadystatechange = () => {};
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
const gateway = jest.fn();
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
    gateway,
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

test('passes on the base64 React Native already holds', () => {
  relay().receive(ask({binary: true, part: true}));
  const request = FakeRequest.last as FakeRequest & {_response?: string};
  request.status = 206;
  request._response = 'AP9HQA==';
  Object.defineProperty(request, 'response', {
    get: () => {
      throw new Error('converted for nothing');
    },
  });
  request.onload();
  expect(calls[2][2]).toBe('AP9HQA==');
});

test('the next block of a film is on its way before the page asks', () => {
  const page = relay();
  const part = (id: number, range: string, ahead = 4) =>
    ask({id, binary: true, part: true, ahead, headers: {range}});
  const arrive = (request: FakeRequest, range: string) => {
    request.status = 206;
    request.response = new Uint8Array([1, 2, 3, 4]).buffer;
    request.getAllResponseHeaders = () => `Content-Range: bytes ${range}\r\n`;
    request.onload();
  };
  const data = () => calls.filter(([, kind]) => kind === 'data').length;
  page.receive(part(1, 'bytes=0-3'));
  const first = FakeRequest.last;
  arrive(first, '0-3/12');
  const second = FakeRequest.last;
  expect(second).not.toBe(first);
  expect(second.sent.range).toBe('bytes=4-7');
  // It came before it was asked for: no other request, and an answer at once.
  arrive(second, '4-7/12');
  expect(data()).toBe(1);
  page.receive(part(2, 'bytes=4-7'));
  expect(data()).toBe(2);
  const third = FakeRequest.last;
  expect(third.sent.range).toBe('bytes=8-11');
  // A jump: the connection ahead closes before another one opens.
  page.receive(part(3, 'bytes=0-3'));
  expect(third.aborted).toBe(true);
  arrive(FakeRequest.last, '0-3/12');
  const ahead = FakeRequest.last;
  page.receive('{"type":"halt"}');
  expect(ahead.aborted).toBe(true);
  // Nothing after the end of the film.
  page.receive(part(4, 'bytes=8-11'));
  const end = FakeRequest.last;
  arrive(end, '8-11/12');
  expect(FakeRequest.last).toBe(end);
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

test('a server that sends the whole film instead of a part is stopped at once', () => {
  const page = relay();
  page.receive(ask({binary: true, part: true}));
  const request = FakeRequest.last;
  request.readyState = 2;
  request.status = 200;
  request.onreadystatechange();
  expect(request.aborted).toBe(true);
  expect(calls.filter(([, kind]) => kind === 'error')).toHaveLength(1);
  // A part is let through.
  page.receive(ask({id: 8, binary: true, part: true}));
  FakeRequest.last.readyState = 2;
  FakeRequest.last.status = 206;
  FakeRequest.last.onreadystatechange();
  expect(FakeRequest.last.aborted).toBe(false);
});

test('hands a film to the page, and ends only the one being read', () => {
  const film = {
    open: jest.fn((url: string, _headers: string) =>
      url.startsWith('http:') ? `http://127.0.0.1:1/${url.slice(-1)}` : '',
    ),
    close: jest.fn(),
    status: () => '{}',
  };
  const run = (script: string) => {
    // eslint-disable-next-line no-eval
    eval(script);
  };
  const said: unknown[][] = [];
  // eslint-disable-next-line no-undef
  (globalThis as any).window = {
    __vegaReply: (...args: unknown[]) => said.push(args),
  };
  const page = createRelay(run, {exit() {}, play() {}, command() {}, gateway() {}, film});
  const open = (id: number, url: string) =>
    page.receive(JSON.stringify({type: 'film', id, url, agent: 'TV'}));
  open(1, 'http://tv.test/a');
  open(2, 'http://tv.test/b');
  expect(film.open).toHaveBeenLastCalledWith(
    'http://tv.test/b',
    'User-Agent: TV',
  );
  expect(said.filter(([, kind]) => kind === 'data')).toEqual([
    [1, 'data', 'http://127.0.0.1:1/a', 0],
    [2, 'data', 'http://127.0.0.1:1/b', 0],
  ]);
  const end = (address: string) =>
    page.receive(JSON.stringify({type: 'filmEnd', address}));
  end('http://127.0.0.1:1/a');
  expect(film.close).not.toHaveBeenCalled();
  end('http://127.0.0.1:1/b');
  expect(film.close).toHaveBeenCalledTimes(1);
  open(3, 'https://tv.test/c');
  expect(
    (said.find(([id, kind]) => id === 3 && kind === 'head')![2] as any).status,
  ).toBe(404);
});

test('hands the messages of the web gateway to the shell', () => {
  const relay = createRelay(() => {}, {
    exit() {},
    play() {},
    command() {},
    gateway,
  });
  const messages = [
    {type: 'gateway', on: true},
    {type: 'gateway-answer', id: 1, status: 200, part: '{}', last: true},
  ];
  messages.forEach((message) => relay.receive(JSON.stringify(message)));
  expect(gateway.mock.calls.map(([message]) => message)).toEqual(messages);
});
