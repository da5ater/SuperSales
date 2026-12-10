import { describe, expect, it } from 'vitest';

import { dataOfEvents } from 'src/pulse/live';

describe('dataOfEvents', () => {
  it('returns the data of each whole event and keeps the unfinished tail', () => {
    const { events, rest } = dataOfEvents('event: next\ndata: {"a":1}\n\n: keepalive\n\nevent: next\ndata: {"b":2}\n\nevent: next\ndata: {"c"');
    expect(events).toEqual(['{"a":1}', '{"b":2}']);
    expect(rest).toBe('event: next\ndata: {"c"');
  });

  it('handles CRLF and an event split across chunks', () => {
    const first = dataOfEvents('event: next\r\ndata: {"x":');
    expect(first.events).toEqual([]);
    expect(dataOfEvents(`${first.rest}1}\r\n\r\n`).events).toEqual(['{"x":1}']);
  });
});
