// Preloaded into the Twenty server and worker by the shell (node --require). Twenty calls
// app.listen(NODE_PORT) with no host, which binds every interface; the shell's sidecars listen on
// loopback only (invariant 10). A listen() given a port and no host gets 127.0.0.1.
const net = require('node:net');

const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (...args) {
  const [first, second] = args;
  const isPort = typeof first === 'number' || (typeof first === 'string' && /^\d+$/.test(first));
  if (isPort && typeof second !== 'string') {
    args.splice(1, second === undefined ? 1 : 0, '127.0.0.1');
  } else if (first && typeof first === 'object' && first.port !== undefined && first.host === undefined && first.path === undefined) {
    args[0] = { ...first, host: '127.0.0.1' };
  }
  return listen.apply(this, args);
};
