// dm1-trace.js - reads a PCAN .trc trace: DM1 and DM2 faults, a count of every
// message, and the bus load. The file is read piece by piece in the browser and
// is never uploaded. The page itself is in trace-page.js.
(function () {
  'use strict';

  const PGN_DM1 = 0xFECA, PGN_DM2 = 0xFECB, PGN_TP_CM = 0xEC00, PGN_TP_DT = 0xEB00;
  // Versions 1.0 to 1.3: number) time [bus] [Rx|Tx] ID [-] length data. Warning and error lines do not match.
  const LINE_V1 = /^\s*\d+\)\s+([\d.]+)\s+(?:(?:(\d+)\s+)?(?:Rx|Tx)\s+)?([0-9A-F]{4}|[0-9A-F]{8})\s+(?:-\s+)?(\d+)\s*(.*)$/i;
  const DATA_TYPES = new Set(['DT', 'FD', 'FB', 'FE', 'BI']); // 2.x types that carry data
  const LAMP_NAMES = { mil: 'Malfunction', stop: 'Red stop', warning: 'Amber warning', protect: 'Protect' };

  function toBytes(tokens) {
    const end = tokens.findIndex(token => !/^[0-9A-F]{2}$/i.test(token));
    return (end < 0 ? tokens : tokens.slice(0, end)).map(token => parseInt(token, 16));
  }

  // Feed it lines with line(text), then read the totals from finish().
  // onMessage, if given, gets every message, and long messages once their packets are joined.
  function createTraceReader(onMessage) {
    let columns = null; // set by a 2.x header
    let messages = 0, dm1Count = 0, dm2Count = 0, incomplete = 0, unreadable = 0, start = Infinity, end = -Infinity, hasFd = false;
    const buses = new Set();
    const transfers = new Map(); // open multi-packet transfers, by bus, sender and receiver
    const senders = new Map();   // keys of the faults in each controller's latest DM1
    const faults = new Map();    // from DM1
    const oldFaults = new Map(); // from DM2
    const ids = new Map();       // one entry for each identifier on each bus
    const joined = new Map();    // identifiers of the long messages that were joined
    const load = new Map();      // bits on each bus: [without stuff bits, with the most stuff bits possible]

    function parse(text) {
      if (columns) {
        const tokens = text.trim().split(/\s+/);
        const at = letter => tokens[columns.indexOf(letter)];
        if (!DATA_TYPES.has(at('T'))) return null;
        return { time: Number(at('O')), bus: columns.includes('B') ? at('B') : '', id: at('I'), fd: at('T') !== 'DT', data: toBytes(tokens.slice(columns.indexOf('D'))) };
      }
      const m = LINE_V1.exec(text);
      return m && { time: Number(m[1]), bus: m[2] || '', id: m[3], fd: false, data: toBytes(m[5].split(/\s+/)).slice(0, Number(m[4])) };
    }

    // DM1 holds the active faults, DM2 the previously active ones, in the same layout.
    function addFaults(pgn, bytes, time, bus, source) {
      const decoded = window.j1939.decodeDm1Bytes(bytes);
      if (decoded.error) { unreadable++; return; }
      const isDm1 = pgn === PGN_DM1;
      if (isDm1) dm1Count++; else dm2Count++;
      const store = isDm1 ? faults : oldFaults;
      const sender = `${bus}|${source}`;
      const previous = senders.get(sender);
      const current = new Set();
      const lamps = decoded.lamps.filter(lamp => lamp.on).map(lamp => LAMP_NAMES[lamp.key]).join(', ');
      for (const fault of decoded.faults) {
        const key = [bus, source, fault.spn, fault.fmi, fault.cm].join('|');
        if (current.has(key)) continue;
        current.add(key);
        const seen = store.get(key) || { ...fault, bus, source, first: time, messages: 0, spans: [] };
        store.set(key, Object.assign(seen, { count: fault.count, lamps, last: time, messages: seen.messages + 1 }));
        // A span runs from the first to the last DM1 in a row that holds the fault.
        if (previous && previous.has(key) && seen.spans.length) seen.spans[seen.spans.length - 1][1] = time;
        else seen.spans.push([time, time]);
      }
      if (isDm1) senders.set(sender, current);
    }

    const isFaultPgn = pgn => pgn === PGN_DM1 || pgn === PGN_DM2;
    function drop(key) {
      const transfer = transfers.get(key);
      if (transfer && isFaultPgn(transfer.pgn)) incomplete++;
      transfers.delete(key);
    }

    // A message longer than 8 bytes arrives as an announcement (TP.CM) and
    // numbered packets of 7 bytes (TP.DT).
    function announce(key, data) {
      if (data.length < 8) return;
      const control = data[0];
      const pgn = data[5] | (data[6] << 8) | (data[7] << 16);
      if (control === 32 || control === 16) { // broadcast announcement, or request to send
        drop(key);
        const size = data[1] | (data[2] << 8);
        if (size > 8 && data[3] === Math.ceil(size / 7)) transfers.set(key, { pgn, size, total: data[3], packets: [], received: 0 });
      } else if (control === 255 && transfers.has(key) && transfers.get(key).pgn === pgn) drop(key);
    }

    function addPacket(key, data, time, bus, source, target) {
      const transfer = transfers.get(key);
      if (!transfer || data.length < 2 || data[0] < 1 || data[0] > transfer.total) return;
      if (!transfer.packets[data[0] - 1]) transfer.received++;
      transfer.packets[data[0] - 1] = data.slice(1);
      if (transfer.received < transfer.total) return;
      transfers.delete(key);
      const { pgn } = transfer;
      const bytes = transfer.packets.flat().slice(0, transfer.size);
      if (isFaultPgn(pgn)) addFaults(pgn, bytes, time, bus, source);
      const isAddressed = ((pgn >> 8) & 0xFF) < 240;
      const id = 0x18000000 + (pgn & 0x3FFFF) * 256 + source + (isAddressed ? target * 256 : 0);
      joined.set(`${bus}|${id}`, { bus, id, extended: true });
      if (onMessage) onMessage({ bus, id, extended: true, data: bytes, time });
    }

    function count(id, extended, { bus, data, fd }, time) {
      start = Math.min(start, time);
      end = Math.max(end, time);
      const key = `${bus}|${extended ? 'x' : 's'}${id}`;
      const seen = ids.get(key);
      if (seen) {
        seen.longest = Math.max(seen.longest, time - seen.last);
        seen.last = time;
        seen.count++;
      } else ids.set(key, { bus, id, extended, count: 1, first: time, last: time, longest: 0 });
      if (fd) { hasFd = true; return; }
      // Bits of one classic CAN frame, with the 3-bit gap after it. Stuff bits depend on the data.
      const bits = (extended ? 67 : 47) + 8 * data.length;
      const total = load.get(bus) || [0, 0];
      total[0] += bits;
      total[1] += bits + Math.floor(((extended ? 54 : 34) + 8 * data.length - 1) / 4);
      load.set(bus, total);
    }

    function line(text) {
      if (/^\s*;/.test(text)) {
        const header = /^\s*;\$(COLUMNS|FILEVERSION)=(\S+)/.exec(text);
        if (header && header[1] === 'COLUMNS') columns = header[2].split(',');
        else if (header && header[2].startsWith('2') && !columns) columns = 'N,O,T,I,d,l,D'.split(',');
        return;
      }
      const message = parse(text);
      if (!message || !message.id || !Number.isFinite(message.time)) return;
      const id = parseInt(message.id, 16);
      if (!/^[0-9A-F]+$/i.test(message.id) || id > 0x1FFFFFFF) return;
      messages++;
      const { bus, data } = message;
      const time = message.time / 1000;
      const extended = message.id.length === 8;
      count(id, extended, message, time);
      if (onMessage) onMessage({ bus, id, extended, data, time });
      if (!extended) return; // 11-bit identifier, not J1939
      const source = id & 0xFF, target = (id >>> 8) & 0xFF;
      const pgn = (id >>> 8) & 0x3FFFF;
      const key = `${bus}|${source}|${target}`;
      if (isFaultPgn(pgn)) { buses.add(bus); addFaults(pgn, data, time, bus, source); }
      else if ((pgn & 0x3FF00) === PGN_TP_CM) {
        buses.add(bus);
        // The receiver sends an abort too, so look for its transfer the other way round.
        const reverse = `${bus}|${target}|${source}`;
        announce(data[0] === 255 && transfers.has(reverse) ? reverse : key, data);
      } else if ((pgn & 0x3FF00) === PGN_TP_DT) addPacket(key, data, time, bus, source, target);
    }

    function finish() {
      const order = (a, b) => b.active - a.active || a.bus.localeCompare(b.bus) || a.source - b.source || a.spn - b.spn || a.fmi - b.fmi;
      const isActive = (key, fault) => senders.get(`${fault.bus}|${fault.source}`).has(key);
      const open = [...transfers.values()].filter(transfer => isFaultPgn(transfer.pgn)).length;
      return {
        messages, dm1Count, dm2Count, unreadable, hasFd, incomplete: incomplete + open, manyBuses: buses.size > 1,
        start: messages ? start : 0, end: messages ? end : 0,
        faults: [...faults].map(([key, fault]) => ({ ...fault, active: isActive(key, fault) })).sort(order),
        oldFaults: [...oldFaults.values()].map(fault => ({ ...fault, active: false })).sort(order),
        ids: [...ids.values()].sort((a, b) => b.count - a.count || a.id - b.id),
        joined: [...joined.values()],
        load: [...load].map(([bus, [low, high]]) => ({ bus, low, high })).sort((a, b) => a.bus.localeCompare(b.bus)),
      };
    }
    return { line, finish };
  }

  // Resolves to the totals, or to null when onProgress returned false.
  async function readTrace(file, onProgress, onMessage) {
    const reader = createTraceReader(onMessage);
    const stream = file.stream().getReader();
    const decoder = new TextDecoder();
    let rest = '', done = 0;
    for (;;) {
      const chunk = await stream.read();
      if (chunk.done) break;
      const lines = (rest + decoder.decode(chunk.value, { stream: true })).split(/\r\n|\n|\r/);
      rest = lines.pop();
      lines.forEach(reader.line);
      done += chunk.value.length;
      if (onProgress(done / file.size) === false) { stream.cancel(); return null; }
    }
    if (rest) reader.line(rest);
    return reader.finish();
  }

  function toCsv(found) {
    const { spnName, fmiName, addressName } = window.j1939;
    const cell = value => {
      let text = String(value);
      if (/^[=+@\t\r-]/.test(text)) text = `'${text}`; // a name from a file must not run as a formula in Excel
      return /[",;\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const row = (type, f) => [type, f.bus, f.source, addressName(f.source), f.spn, spnName(f.spn), f.fmi, fmiName(f.fmi), f.cm,
      f.count === 127 ? '' : f.count, f.lamps, f.first.toFixed(3), f.last.toFixed(3),
      type === 'DM2' ? 'Previously active' : f.active ? 'Active' : 'Cleared'];
    return [
      ['Message', 'Bus', 'Address', 'Controller', 'SPN', 'SPN name', 'FMI', 'FMI meaning', 'Conversion method', 'Count', 'Lamps on', 'First seen (s)', 'Last seen (s)', 'At the end'],
      ...found.faults.map(fault => row('DM1', fault)),
      ...found.oldFaults.map(fault => row('DM2', fault)),
    ].map(cells => cells.map(cell).join(',')).join('\r\n') + '\r\n';
  }

  window.dm1Trace = { createTraceReader, readTrace, toCsv };
})();
