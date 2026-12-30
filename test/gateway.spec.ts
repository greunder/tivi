import {createGateway, homeAddress, PORTS, refusal} from '../src/gateway';

const HOST = '192.168.1.30:4780';
const post = (path: string, headers = {}) => ({
  id: 7,
  method: 'POST',
  path,
  body: '{"a":"\u2028"}',
  headers: {
    host: HOST,
    origin: `http://${HOST}`,
    'content-type': 'application/json',
    ...headers,
  } as Record<string, string>,
});
const own = '192.168.1.30';

test('only this page, at this address, may ask', () => {
  const status = (asked: Parameters<typeof refusal>[0]) =>
    refusal(asked, own, 4780);
  expect(status(post('/api'))).toBe(0);
  expect(status({...post('/'), method: 'GET', headers: {host: HOST}})).toBe(0);
  // A website that gave its own name the address of this TV.
  expect(status(post('/api', {host: 'mechant.test:4780'}))).toBe(403);
  expect(
    status({...post('/'), method: 'GET', headers: {host: 'mechant.test'}}),
  ).toBe(403);
  expect(status(post('/api', {host: '192.168.1.30:80'}))).toBe(403);
  // A website that sends to the address itself.
  expect(status(post('/api', {origin: 'http://mechant.test'}))).toBe(403);
  expect(status(post('/api', {origin: 'null'}))).toBe(403);
  expect(status(post('/api', {'sec-fetch-site': 'cross-site'}))).toBe(403);
  expect(status(post('/api', {'content-type': 'text/plain'}))).toBe(403);
  const without = post('/api').headers;
  delete without.origin;
  expect(status({...post('/api'), headers: without})).toBe(403);
  expect(status(post('/etat'))).toBe(404);
  expect(status({...post('/api'), method: 'GET'})).toBe(404);
  expect(status({...post('/api'), method: 'OPTIONS'})).toBe(405);
});

function setUp(busy: number[] = []) {
  jest.useFakeTimers();
  const events: any[] = [];
  const server = {
    address: '192.168.1.30',
    ask: (_: string) => {},
    start: jest.fn((_: string, port: number, onRequest: (text: string) => void) => {
      server.ask = onRequest;
      return busy.includes(port) ? 'bind: Address already in use' : '';
    }),
    reply: jest.fn(),
    stop: jest.fn(),
    addresses: () => server.address,
  };
  const page = {__tiviGateway: (event: object) => events.push(event)};
  const gateway = createGateway(
    server,
    // eslint-disable-next-line no-new-func
    (script) => new Function('window', script)(page),
    '<html>',
  );
  return {events, gateway, server};
}
afterEach(() => jest.useRealTimers());

test('opens, follows the network and closes', () => {
  const {events, gateway, server} = setUp();
  gateway.receive({type: 'gateway', on: true});
  expect(events).toEqual([{event: 'open', address: HOST}]);
  jest.advanceTimersByTime(20000);
  expect(events).toHaveLength(1);
  server.address = '';
  jest.advanceTimersByTime(5000);
  expect(server.stop).toHaveBeenCalledTimes(1);
  server.address = '10.0.0.4,192.168.2.9';
  jest.advanceTimersByTime(5000);
  expect(events.slice(1)).toEqual([
    {event: 'open', address: ''},
    {event: 'open', address: '192.168.2.9:4780'},
  ]);
  // Another address: the last one is closed, and refused from then on.
  expect(server.start.mock.calls.map(([address]) => address)).toEqual([
    '192.168.1.30',
    '192.168.2.9',
  ]);
  server.ask(JSON.stringify(post('/api')));
  expect(server.reply.mock.calls[0][1]).toBe(403);
  // The page was loaded again: same server, told once more.
  gateway.receive({type: 'gateway', on: true});
  expect(server.start).toHaveBeenCalledTimes(2);
  expect(events).toHaveLength(4);
  gateway.receive({type: 'gateway', on: false});
  gateway.receive({type: 'gateway', on: false});
  expect(server.stop).toHaveBeenCalledTimes(2);
  jest.advanceTimersByTime(20000);
  expect(events).toHaveLength(4);
});

test('closes behind another app, and comes back alone', () => {
  const {events, gateway, server} = setUp();
  gateway.show(false);
  gateway.receive({type: 'gateway', on: true});
  expect(server.start).not.toHaveBeenCalled();
  gateway.show(true);
  expect(events).toEqual([{event: 'open', address: HOST}]);
  gateway.show(false);
  expect(server.stop).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(20000);
  expect(server.start).toHaveBeenCalledTimes(1);
  gateway.show(true);
  expect(server.start).toHaveBeenCalledTimes(2);
  expect(events).toHaveLength(2);
  gateway.close();
  gateway.show(false);
  gateway.show(true);
  expect(server.start).toHaveBeenCalledTimes(2);
});

test('without its library the page is told, and nothing breaks', () => {
  const events: object[] = [];
  const gateway = createGateway(
    null,
    (script) =>
      // eslint-disable-next-line no-new-func
      new Function('window', script)({
        __tiviGateway: (event: object) => events.push(event),
      }),
    '<html>',
  );
  jest.useFakeTimers();
  gateway.receive({type: 'gateway', on: true});
  jest.advanceTimersByTime(20000);
  gateway.close();
  expect(events).toEqual([{event: 'failed'}]);
});

test('takes another port, or says that none is free', () => {
  const taken = setUp([4780]);
  taken.gateway.receive({type: 'gateway', on: true});
  expect(taken.events[0].address).toBe('192.168.1.30:4781');
  const none = setUp(PORTS);
  none.gateway.receive({type: 'gateway', on: true});
  expect(none.events[0].event).toBe('failed');
});

test('hands requests to the page, and its answers back', () => {
  const {events, gateway, server} = setUp();
  gateway.receive({type: 'gateway', on: true});
  server.ask(JSON.stringify({...post('/'), method: 'GET'}));
  expect(server.reply.mock.calls[0].slice(0, 2)).toEqual([7, 200]);
  expect(server.reply.mock.calls[0][3]).toBe('<html>');
  server.ask(JSON.stringify(post('/api', {origin: 'http://mechant.test'})));
  expect(server.reply.mock.calls[1][1]).toBe(403);
  expect(events).toHaveLength(1);
  server.ask(JSON.stringify(post('/api')));
  expect(events[1]).toEqual({
    event: 'ask',
    id: 7,
    path: '/api',
    body: '{"a":"\u2028"}',
  });
  const answer = {type: 'gateway-answer' as const, id: 7, status: 200};
  gateway.receive({...answer, part: '{"b"', last: false});
  expect(server.reply).toHaveBeenCalledTimes(2);
  gateway.receive({...answer, part: ':1}', last: true});
  expect(server.reply.mock.calls[2][3]).toBe('{"b":1}');
});

test('shows the address of the home network first', () => {
  expect(homeAddress(['10.8.0.2', '192.168.1.4'])).toBe('192.168.1.4');
  expect(homeAddress(['169.254.3.3', '10.0.0.4'])).toBe('10.0.0.4');
  expect(homeAddress([])).toBe('');
});
