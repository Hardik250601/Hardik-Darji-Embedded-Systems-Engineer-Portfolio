// can-database.js - reads the messages and signals in a Vector .dbc or PCAN .sym
// file, and works out signal values from CAN data. It has no page code.
(function () {
  'use strict';

  const QUOTED = '"(?:\\\\.|[^"\\\\\\r\\n])*"';
  const unquote = text => (text.startsWith('"') ? text.slice(1, -1).replace(/\\(.)/g, '$1') : text);
  const isUsable = layout => layout.length >= 1 && layout.length <= 64 && Number.isFinite(layout.factor) && Number.isFinite(layout.offset);

  // A message is { name, extended, from, to, anySource, signals }. Each signal name maps to a
  // list of layouts, because a multiplexed message can place the same signal differently.
  const newMessage = (name, extended, from, to) =>
    ({ name, extended, from, to, anySource: extended && (from & 0xFF) === 0xFE, signals: new Map() });

  function parseDbc(text) {
    const messages = new Map();
    let message = null, skipped = 0;
    for (const line of text.split(/\r\n|\n|\r/)) {
      const head = /^\s*BO_\s+(\d+)\s+(\w+)\s*:/.exec(line);
      if (head) {
        const number = Number(head[1]);
        const extended = number >= 0x80000000; // the top bit marks a 29-bit identifier
        const id = extended ? number - 0x80000000 : number;
        message = id <= 0x1FFFFFFF ? newMessage(head[2], extended, id, id) : null; // above: signals without a message
        if (message) messages.set(head[1], message);
        continue;
      }
      if (!/^\s*SG_\s/.test(line) || !message) continue;
      const m = /^\s*SG_\s+(\w+)\s*(M|m\d+M?)?\s*:\s*(\d+)\|(\d+)@([01])([+-])\s*\(([^,]+),([^)]+)\)\s*\[([^|]*)\|([^\]]*)\]\s*"([^"]*)"/.exec(line);
      if (!m) { skipped++; continue; }
      const layout = {
        start: Number(m[3]), length: Number(m[4]), big: m[5] === '0', signed: m[6] === '-', float: false,
        factor: Number(m[7]), offset: Number(m[8]), min: Number(m[9]), max: Number(m[10]), unit: m[11], labels: null, when: null,
      };
      if (!isUsable(layout)) { skipped++; continue; }
      if (m[2] === 'M') message.selector = layout;
      else if (m[2]) layout.group = parseInt(m[2].slice(1), 10);
      message.signals.set(m[1], [layout]);
    }
    const layoutOf = (id, name) => messages.has(id) && (messages.get(id).signals.get(name) || [])[0];
    for (const m of text.matchAll(/^\s*SG_MUL_VAL_\s+(\d+)\s+(\w+)\s+(\w+)\s+([\d\s,-]+);/gm)) {
      const layout = layoutOf(m[1], m[2]), selector = layoutOf(m[1], m[3]);
      if (layout && selector) layout.when = { selector, ranges: m[4].split(',').map(range => range.split('-').map(Number)) };
    }
    for (const { signals, selector } of messages.values()) {
      for (const [layout] of signals.values()) {
        if (layout.group !== undefined && !layout.when && selector) layout.when = { selector, ranges: [[layout.group, layout.group]] };
      }
    }
    for (const m of text.matchAll(/^\s*VAL_\s+(\d+)\s+(\w+)((?:\s+-?\d+\s+"[^"]*")+)\s*;/gm)) {
      const layout = layoutOf(m[1], m[2]);
      if (layout) layout.labels = new Map([...m[3].matchAll(/(-?\d+)\s+"([^"]*)"/g)].map(pair => [Number(pair[1]), pair[2]]));
    }
    for (const m of text.matchAll(/^\s*SIG_VALTYPE_\s+(\d+)\s+(\w+)\s*:?\s*([12])\s*;/gm)) {
      const layout = layoutOf(m[1], m[2]);
      if (layout) layout.float = layout.length === (m[3] === '1' ? 32 : 64);
    }
    // Vector marks a message that is defined by its PGN, for any sender, with format 3.
    for (const m of text.matchAll(/^\s*BA_\s+"VFrameFormat"\s+BO_\s+(\d+)\s+3\s*;/gm)) {
      if (messages.has(m[1])) messages.get(m[1]).anySource = true;
    }
    return { messages: [...messages.values()], skipped };
  }

  function parseSym(text) {
    const clean = text.replace(new RegExp(`${QUOTED}|//.*`, 'g'), part => (part.startsWith('"') ? part : ''));
    const enums = new Map();
    for (const m of clean.matchAll(new RegExp(`^\\s*enum[\\s=]\\s*(${QUOTED}|[^\\s(]+)\\s*\\(((?:${QUOTED}|[^")])*)\\)`, 'gim'))) {
      const pairs = [...m[2].matchAll(new RegExp(`(-?[0-9A-F]+)(h?)\\s*=\\s*(${QUOTED})`, 'gi'))];
      enums.set(unquote(m[1]), new Map(pairs.map(pair => [parseInt(pair[1], pair[2] ? 16 : 10), unquote(pair[3])])));
    }

    let skipped = 0;
    // Returns a layout from a type, a length and what follows them, or null when it cannot be plotted.
    function layoutFrom(type, length, rest, start) {
      const attributes = {};
      const flags = rest.replace(new RegExp(`/(\\w+):(${QUOTED}|\\S*)`, 'g'), (all, key, value) => { attributes[key.toLowerCase()] = unquote(value); return ''; });
      const kind = type.toLowerCase();
      const size = { bit: 1, char: 8, float: 32, double: 64 }[kind] || Number(length);
      if (kind === 'string' || kind === 'raw' || !size) return null;
      const number = (key, fallback) => (attributes[key] === undefined ? fallback : Number(attributes[key]));
      const big = /(^|\s)-m(\s|$)/.test(flags);
      return {
        start, length: size, big, signed: kind === 'signed', float: kind === 'float' || kind === 'double',
        factor: number('f', 1), offset: number('o', 0), min: number('min', NaN), max: number('max', NaN),
        unit: attributes.u || '', labels: enums.get(attributes.e || unquote(type)) || null, when: null,
      };
    }
    // PCAN counts Motorola start bits from the left of each byte. DBC, used here, counts from the right.
    const place = (layout, start) => ({ ...layout, start: layout.big ? start ^ 7 : start });

    const shared = new Map(); // {SIGNALS}, used by name in version 6
    const messages = [];
    let inShared = false, message = null, block = null;
    const add = (name, layout) => {
      if (!layout || !isUsable(layout) || !message) { skipped++; return; }
      layout.when = block.when;
      message.signals.set(name, [...(message.signals.get(name) || []), layout]);
    };
    for (const raw of clean.split(/\r\n|\n|\r/)) {
      const line = raw.trim();
      const section = /^\{(\w+)\}/.exec(line);
      if (section) { inShared = section[1].toUpperCase() === 'SIGNALS'; block = null; continue; }
      const title = /^\[(.+)\]$/.exec(line);
      if (title) {
        const name = unquote(title[1]);
        message = messages.find(other => other.name === name) || null; // a repeated block is another multiplex group
        block = { name, when: null };
        continue;
      }
      const pair = /^(\w+)\s*=\s*(.*)$/.exec(line);
      if (!pair) continue;
      const key = pair[1].toLowerCase(), value = pair[2];
      const signal = (key === 'sig' || key === 'var') && new RegExp(`^(${QUOTED}|[^\\s=]+)\\s+(.*)$`).exec(value);
      if (inShared && signal) {
        const m = new RegExp(`^(${QUOTED}|\\S+)(?:\\s+(\\d+))?(.*)$`).exec(signal[2]);
        shared.set(unquote(signal[1]), layoutFrom(m[1], m[2], m[3], 0));
      } else if (!block) continue;
      else if (key === 'id') {
        const m = /^([0-9A-F]+)h(?:\s*-\s*([0-9A-F]+)h)?/i.exec(value);
        if (!m) { message = null; skipped++; continue; }
        const from = parseInt(m[1], 16);
        const same = messages.find(other => other.name === block.name && other.from === from);
        message = same || newMessage(block.name, m[1].length === 8 || block.extended === true, from, m[2] ? parseInt(m[2], 16) : from);
        if (!same) messages.push(message);
      } else if (key === 'type') {
        block.extended = /extended/i.test(value);
        if (message && block.extended) Object.assign(message, { extended: true, anySource: (message.from & 0xFF) === 0xFE });
      } else if (key === 'mux') {
        const m = new RegExp(`^(${QUOTED}|\\S+)\\s+(\\d+),(\\d+)\\s+([0-9A-F]+)(h?)(.*)$`, 'i').exec(value);
        if (!m) { skipped++; message = null; continue; } // without it, the group's signals would be decoded from other groups
        const selector = layoutFrom('unsigned', m[3], m[6], 0);
        const wanted = parseInt(m[4], m[5] ? 16 : 10);
        block.when = { selector: place(selector, Number(m[2])), ranges: [[wanted, wanted]] };
      } else if (signal && key === 'sig' && /^\d+/.test(signal[2])) {
        const name = unquote(signal[1]), layout = shared.get(name);
        add(name, layout && place(layout, parseInt(signal[2], 10)));
      } else if (signal) {
        const m = new RegExp(`^(${QUOTED}|\\S+)\\s+(\\d+)(?:,(\\d+))?(.*)$`).exec(signal[2]);
        const layout = m && layoutFrom(m[1], m[3], m[4], 0);
        add(unquote(signal[1]), layout && place(layout, Number(m[2])));
      }
    }
    return { messages, skipped };
  }

  // Returns { messages, skipped }. skipped counts the signals that could not be used.
  function parse(text) {
    const isSym = /^\s*FormatVersion\s*=/m.test(text);
    if (!isSym && !/^\s*BO_\s/m.test(text)) return { messages: [], skipped: 0 };
    return isSym ? parseSym(text) : parseDbc(text);
  }

  // Older tools save these files as Windows text, so a unit such as °C is not valid UTF-8.
  function decodeText(buffer) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); } catch { return new TextDecoder('windows-1252').decode(buffer); }
  }

  const pgnOf = id => { const pgn = (id >>> 8) & 0x3FFFF; return ((pgn >> 8) & 0xFF) < 240 ? pgn & 0x3FF00 : pgn; };

  // The priority does not change what a 29-bit message holds, so it is ignored after an exact match fails.
  function find(database, id, extended) {
    const list = database.messages.filter(message => message.extended === extended);
    const low = number => number & 0x03FFFFFF;
    return list.find(message => id >= message.from && id <= message.to)
      || (extended && (list.find(message => low(id) >= low(message.from) && low(id) <= low(message.to))
        || list.find(message => message.anySource && pgnOf(message.from) === pgnOf(id)))) || null;
  }

  // Whole numbers above 2^53 lose their last digits, which a plot cannot show anyway.
  function rawValue(layout, data) {
    const { start, length, big } = layout;
    const bytes = layout.float ? new Uint8Array(length / 8) : null;
    let value = 0;
    for (let i = 0; i < length; i++) { // from the highest bit to the lowest
      let byte, bit;
      if (big) { const place = (start ^ 7) + i; byte = place >> 3; bit = 7 - (place & 7); }
      else { const place = start + length - 1 - i; byte = place >> 3; bit = place & 7; }
      if (byte >= data.length) return null;
      const one = (data[byte] >> bit) & 1;
      if (bytes) bytes[i >> 3] |= one << (7 - (i & 7)); else value = value * 2 + one;
    }
    if (bytes) { const view = new DataView(bytes.buffer); return length === 32 ? view.getFloat32(0) : view.getFloat64(0); }
    return layout.signed && value >= 2 ** (length - 1) ? value - 2 ** length : value;
  }

  function isPresent(layout, data, depth = 0) {
    if (!layout.when) return true;
    const { selector, ranges } = layout.when;
    if (depth > 8 || !isPresent(selector, data, depth + 1)) return false; // depth: a damaged file can point in a circle
    const value = rawValue(selector, data);
    return value !== null && ranges.some(([from, to = from]) => value >= from && value <= to);
  }

  // Returns the value, null when the message does not hold the signal, or
  // undefined when J1939 marks it as an error or not available (FE and FF).
  function read(message, name, data) {
    const layout = message.signals.get(name).find(option => isPresent(option, data));
    const raw = layout ? rawValue(layout, data) : null;
    if (raw === null || !Number.isFinite(raw)) return null;
    const value = raw * layout.factor + layout.offset;
    const { length, max } = layout;
    if (message.extended && !layout.signed && !layout.float && [8, 16, 32].includes(length) && raw >= 0xFE * 2 ** (length - 8)
      && (max > layout.min ? value > max : message.anySource)) return undefined;
    return value;
  }

  window.canDatabase = { parse, decodeText, find, read };
})();
