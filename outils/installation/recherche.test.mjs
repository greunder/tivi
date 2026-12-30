// La recherche de la télé (install.sh) couvre tout le réseau du Mac, sans jamais rien contacter ici.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

const script = readFileSync(new URL('../../install.sh', import.meta.url), 'utf8');
const search = /<<'JS'\n([\s\S]*?)\nJS\n/.exec(script)[1];
const run = (cidr, tv) => {
  const fake = `{
    const os = require('node:os'), net = require('node:net'), {EventEmitter} = require('node:events');
    os.networkInterfaces = () => ({en0: [{family: 'IPv4', internal: false, address: '${cidr.split('/')[0]}', cidr: '${cidr}'}]});
    let count = 0;
    net.connect = ({host, port}) => {
      count++;
      const socket = new EventEmitter();
      socket.destroy = () => {}; socket.setTimeout = () => {};
      setImmediate(() => socket.emit(host === '${tv}' && port === 5555 ? 'connect' : 'error'));
      return socket;
    };
    process.on('exit', () => console.error(count));}
`;
  const {stdout, stderr} = spawnSync(process.execPath, ['-'], {input: fake + search, encoding: 'utf8', timeout: 10_000});
  return [stdout.trim(), Number(stderr)];
};

test('a usual home network', () => assert.deepEqual(run('192.168.1.100/24', '192.168.1.20'), ['192.168.1.20', 253]));
test('a wider network: the TV is in another block', () =>
  assert.deepEqual(run('192.168.4.10/22', '192.168.7.200'), ['192.168.7.200', 1021]));
test('a huge network is limited to the nearest addresses', () => assert.equal(run('10.0.5.4/8', '')[1], 253));
