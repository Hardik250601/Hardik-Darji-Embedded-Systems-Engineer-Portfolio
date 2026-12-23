// j1939-decoder.js - splits a 29-bit CAN identifier into its J1939 fields, and
// decodes the lamps and trouble codes in the data of a DM1 message.
(function () {
  'use strict';

  // Names from SAE J1939-71, -73, -21 and -81. A short list of common PGNs, not the full database.
  const PGN_NAMES = {
    0: 'Torque/Speed Control 1 (TSC1)',
    59392: 'Acknowledgment (ACKM)',
    59904: 'Request (RQST)',
    60160: 'Transport Protocol, Data Transfer (TP.DT)',
    60416: 'Transport Protocol, Connection Management (TP.CM)',
    60928: 'Address Claimed (AC)',
    61184: 'Proprietary A',
    61443: 'Electronic Engine Controller 2 (EEC2)',
    61444: 'Electronic Engine Controller 1 (EEC1)',
    65226: 'Active Diagnostic Trouble Codes (DM1)',
    65227: 'Previously Active Diagnostic Trouble Codes (DM2)',
    65253: 'Engine Hours, Revolutions (HOURS)',
    65262: 'Engine Temperature 1 (ET1)',
    65263: 'Engine Fluid Level/Pressure 1 (EFL/P1)',
    65265: 'Cruise Control/Vehicle Speed 1 (CCVS1)',
    65266: 'Fuel Economy, Liquid (LFE)',
    65269: 'Ambient Conditions (AMB)',
    65271: 'Vehicle Electrical Power 1 (VEP1)',
    65276: 'Dash Display (DD)',
    126720: 'Proprietary A2',
  };
  const ADDRESS_NAMES = {
    0: 'Engine #1', 3: 'Transmission #1', 11: 'Brakes, system controller',
    23: 'Instrument cluster #1', 33: 'Body controller',
    249: 'Off-board diagnostic service tool #1', 254: 'Null address, sender has no address',
  };

  const hex = (value, width) => value.toString(16).toUpperCase().padStart(width, '0');

  // Returns the decoded fields, or { error } with a message for the visitor.
  function decode(text) {
    const digits = String(text).trim().replace(/^0x/i, '').replace(/[\s_]/g, '').replace(/[xh]$/i, '');
    if (!digits) return { error: 'Enter an identifier, for example 18FEF100.' };
    if (!/^[0-9a-f]+$/i.test(digits)) return { error: 'Use hexadecimal digits only: 0 to 9 and A to F.' };
    if (digits.length <= 3) return { error: 'This looks like an 11-bit identifier. J1939 uses 29-bit identifiers, written as 8 hex digits.' };
    if (digits.length > 8) return { error: 'Too long. A 29-bit identifier has at most 8 hex digits. Leave out the data bytes.' };
    const id = parseInt(digits, 16);
    if (id > 0x1FFFFFFF) {
      const flagged = id >= 0x80000000 && (id & 0x60000000) === 0;
      return { error: flagged
        ? `Bit 31 is set. Some tools use it to mark extended frames. Try ${hex(id & 0x1FFFFFFF, 8)}.`
        : 'Too large. The highest 29-bit identifier is 1FFFFFFF.' };
    }

    const priority = id >>> 26, edp = (id >>> 25) & 1, dp = (id >>> 24) & 1;
    const pf = (id >>> 16) & 0xFF, ps = (id >>> 8) & 0xFF, source = id & 0xFF;
    const broadcast = pf >= 240; // PDU2: PS extends the PGN. PDU1: PS is the destination.
    const pgn = (edp << 17) | (dp << 16) | (pf << 8) | (broadcast ? ps : 0);
    let name = PGN_NAMES[pgn] || '';
    if (pgn >= 0xFF00 && pgn <= 0xFFFF) name = 'Proprietary B';
    let warning = '';
    if (edp && dp) warning = 'Both page bits are set. That marks an ISO 15765-3 diagnostic frame, not a J1939 message, so the PGN does not apply.';
    else if (edp) warning = 'The extended data page bit is set. SAE reserves this page, so check the identifier.';
    return { id, priority, edp, dp, pf, ps, source, broadcast, pgn, name, destination: broadcast ? null : ps, warning };
  }

  function addressText(address, isDestination) {
    if (address === 255) return isDestination ? 'All nodes (global address)' : 'Global address, not valid as a source';
    return ADDRESS_NAMES[address] || 'No name in this page’s list';
  }

  // ---------- DM1, active diagnostic trouble codes ----------

  // Bit position of each 2-bit field. Byte 1 is the lamp state, byte 2 its flash state.
  const LAMPS = [['mil', 6], ['stop', 4], ['warning', 2], ['protect', 0]];
  const LAMP_ON = ['On, slow flash', 'On, fast flash', 'On, flash state reserved', 'On, steady'];
  const LAMP_STATE = ['Off', '', 'Reserved value', 'Not available'];
  const SPN_NAMES = {
    84: 'Wheel-based vehicle speed', 91: 'Accelerator pedal position 1', 94: 'Engine fuel delivery pressure',
    97: 'Water in fuel indicator', 100: 'Engine oil pressure', 105: 'Engine intake manifold temperature',
    108: 'Barometric pressure', 110: 'Engine coolant temperature', 111: 'Engine coolant level',
    168: 'Battery potential', 190: 'Engine speed', 639: 'J1939 network 1',
  };
  const FMI_NAMES = [
    'Above normal range, most severe', 'Below normal range, most severe', 'Data erratic, intermittent or incorrect',
    'Voltage above normal, or shorted to high source', 'Voltage below normal, or shorted to low source',
    'Current below normal, or open circuit', 'Current above normal, or grounded circuit',
    'Mechanical system not responding, or out of adjustment', 'Abnormal frequency, pulse width or period',
    'Abnormal update rate', 'Abnormal rate of change', 'Root cause not known', 'Bad intelligent device or component',
    'Out of calibration', 'Special instructions', 'Above normal range, least severe',
    'Above normal range, moderately severe', 'Below normal range, least severe',
    'Below normal range, moderately severe', 'Received network data in error', 'Data drifted high', 'Data drifted low',
  ];
  FMI_NAMES[31] = 'Condition exists';

  // Returns { lamps, faults, warning }, or { error } with a message for the visitor.
  function decodeDm1(text) {
    const digits = String(text).replace(/0x/gi, ' ').replace(/[\s,;:_-]/g, '');
    if (!digits) return { error: 'Enter the data bytes, for example 40 FF 7F 02 02 00 FF FF.' };
    if (!/^[0-9a-f]+$/i.test(digits)) return { error: 'Use hexadecimal digits only: 0 to 9 and A to F.' };
    if (digits.length % 2) return { error: 'One digit is missing. Write each byte as two hex digits.' };
    return decodeDm1Bytes(digits.match(/../g).map(pair => parseInt(pair, 16)));
  }

  function decodeDm1Bytes(bytes) {
    if (bytes.length < 6) return { error: 'Too short. A DM1 has 2 lamp bytes and at least one 4-byte trouble code.' };

    const lamps = LAMPS.map(([key, shift]) => {
      const state = (bytes[0] >> shift) & 3;
      return { key, on: state === 1, text: state === 1 ? LAMP_ON[(bytes[1] >> shift) & 3] : LAMP_STATE[state] };
    });
    const faults = [];
    const whole = bytes.length - (bytes.length - 2) % 4; // bytes after this point can only be padding
    for (let i = 2; i < whole; i += 4) {
      const [low, middle, high, last] = bytes.slice(i, i + 4);
      if (!(low | middle | high | last)) continue;            // all zeros: no active fault
      if ((low & middle & high & last) === 0xFF) continue;    // all ones: padding
      faults.push({ spn: ((high >> 5) << 16) | (middle << 8) | low, fmi: high & 31, cm: last >> 7, count: last & 127 });
    }
    const warnings = [];
    if (bytes.slice(whole).some(byte => byte !== 0xFF)) {
      warnings.push('The last bytes are not FF padding. Check that the data is complete, and that packet numbers are removed from a multi-packet message.');
    }
    if (faults.some(fault => fault.cm)) {
      warnings.push('A conversion method bit is set. That marks an older SPN layout, so the SPN shown for that fault may be wrong.');
    }
    return { bytes, lamps, faults, warning: warnings.join(' ') };
  }

  function spnText(spn) {
    if (SPN_NAMES[spn]) return SPN_NAMES[spn];
    if (spn >= 516096) return 'Proprietary. Look it up in the maker’s fault list.';
    return 'Not in this page’s short list. Look it up in the J1939 Digital Annex.';
  }

  // Adds the names in a CSV with the SPN first and its name second. Returns how many were found.
  function addSpnNames(text) {
    let count = 0;
    for (const line of text.split(/\r\n|\n|\r/)) {
      const m = /^\s*"?(\d{1,6})"?\s*([,;\t])\s*("(?:[^"]|"")*"|.*)/.exec(line);
      const spn = m && Number(m[1]);
      if (!m || spn > 0x7FFFF) continue;
      const name = (m[3].startsWith('"') && m[3].length > 1 ? m[3].replace(/^"|"$/g, '').replace(/""/g, '"') : m[3].split(m[2])[0]).trim();
      if (name) { SPN_NAMES[spn] = name; count++; }
    }
    if (count) document.dispatchEvent(new Event('spn-names'));
    return count;
  }

  window.j1939 = {
    decode, decodeDm1, decodeDm1Bytes, addSpnNames,
    spnName: spn => SPN_NAMES[spn] || (spn >= 516096 ? 'Proprietary' : ''),
    fmiName: fmi => FMI_NAMES[fmi] || 'Reserved',
    addressName: address => ADDRESS_NAMES[address] || '',
  };

  // The page shows its four tools as cards, and one tool at a time once a card is opened.
  document.addEventListener('DOMContentLoaded', () => {
    const views = [...document.querySelectorAll('[data-view]')];
    if (!views.length) return;
    const pageTitle = document.title;
    function open(isLoad) {
      const query = new URLSearchParams(location.search);
      const name = location.hash.slice(1) || (query.has('id') ? 'identifier' : query.has('dm1') ? 'dm1' : 'tools');
      if (!views.some(view => view.dataset.view === name)) return; // another anchor, such as the skip link
      views.forEach(view => { view.hidden = view.dataset.view !== name; });
      document.getElementById('all-tools').hidden = name === 'tools';
      const heading = document.getElementById(name) || document.querySelector('h1');
      document.title = name === 'tools' ? pageTitle : `${heading.textContent} - J1939 decoder`;
      window.scrollTo({ top: 0, behavior: 'instant' });
      if (!isLoad) heading.focus({ preventScroll: true });
    }
    window.addEventListener('hashchange', () => open(false));
    open(true);
  });

  // Saves the tools on this device, for use without internet. The scope covers this page only.
  window.addEventListener('load', async () => {
    const ready = document.getElementById('offline-ready');
    if (!ready || !('serviceWorker' in navigator)) return;
    try {
      await navigator.serviceWorker.register('offline-worker.js', { scope: 'j1939-decoder' });
      await navigator.serviceWorker.ready;
      ready.hidden = false;
      // Saves the web fonts too (Latin letters only). Without them the page still works, in a standard font.
      const fonts = await caches.open('j1939-fonts');
      const { href } = document.querySelector('link[href^="https://fonts.googleapis.com/css2"]');
      await fonts.add(href);
      const css = await (await fonts.match(href)).text();
      await fonts.addAll([...new Set([...css.matchAll(/\/\* latin \*\/[^}]*?url\((https:[^)]+)\)/g)].map(match => match[1]))]);
    } catch { /* private window, blocked storage or offline: the page works as before */ }
  });

  document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('j1939-form');
    if (!form) return;
    const input = document.getElementById('j1939-id');
    const error = document.getElementById('j1939-error');
    const result = document.getElementById('j1939-result');
    const set = (id, text) => { document.getElementById(id).textContent = text; };

    function show() {
      const d = decode(input.value);
      error.textContent = d.error || '';
      input.setAttribute('aria-invalid', String(Boolean(d.error)));
      result.hidden = Boolean(d.error);
      if (d.error) return null;
      const bits = d.id.toString(2).padStart(29, '0');
      [['priority', 0, 3], ['edp', 3, 4], ['dp', 4, 5], ['pf', 5, 13], ['ps', 13, 21], ['sa', 21, 29]]
        .forEach(([field, from, to]) => set(`bits-${field}`, bits.slice(from, to)));
      set('ps-role', d.broadcast ? 'Group extension' : 'Destination');
      const isJ1939 = !(d.edp && d.dp);
      set('out-pgn', isJ1939 ? `${d.pgn} (0x${hex(d.pgn, 4)})` : 'Does not apply');
      set('out-name', !isJ1939 ? 'Does not apply' : d.name || 'Not in this page’s short list. Look it up in the J1939 Digital Annex.');
      set('out-priority', `${d.priority} (0 is highest, 7 is lowest)`);
      set('out-source', `${d.source} (0x${hex(d.source, 2)}): ${addressText(d.source, false)}`);
      set('out-destination', d.broadcast
        ? 'All nodes. PDU2 messages are always broadcast.'
        : `${d.destination} (0x${hex(d.destination, 2)}): ${addressText(d.destination, true)}`);
      set('out-format', d.broadcast
        ? `PDU2, because PF is ${d.pf} (240 or more)`
        : `PDU1, because PF is ${d.pf} (below 240)`);
      set('out-warning', d.warning);
      return d;
    }

    // Keep the address bar in step, so a decoded identifier can be shared as a link.
    function commit() {
      const d = show();
      if (d) { try { history.replaceState(null, '', `?id=${hex(d.id, 8)}#identifier`); } catch { /* file:// pages */ } }
    }

    form.addEventListener('submit', event => { event.preventDefault(); commit(); });
    input.addEventListener('input', show);
    document.getElementById('j1939-examples').addEventListener('click', event => {
      const button = event.target.closest('button[data-id]');
      if (button) { input.value = button.dataset.id; commit(); }
    });
    const shared = new URLSearchParams(location.search).get('id');
    if (shared) input.value = shared.slice(0, 20);
    show();
  });

  document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('dm1-form');
    if (!form) return;
    const input = document.getElementById('dm1-data');
    const error = document.getElementById('dm1-error');
    const result = document.getElementById('dm1-result');
    const list = document.getElementById('dm1-faults');

    function faultItem(fault) {
      const item = document.createElement('li');
      const rows = document.createElement('dl');
      rows.className = 'spec';
      [['SPN', `${fault.spn}: ${spnText(fault.spn)}`],
        ['FMI', `${fault.fmi}: ${FMI_NAMES[fault.fmi] || 'Reserved'}`],
        ['Count', fault.count === 127 ? 'Not available' : String(fault.count)]].forEach(([term, text]) => {
        const row = document.createElement('div');
        const dt = document.createElement('dt');
        const dd = document.createElement('dd');
        dt.textContent = term;
        dd.textContent = text;
        row.append(dt, dd);
        rows.append(row);
      });
      item.append(rows);
      return item;
    }

    function show() {
      const d = decodeDm1(input.value);
      error.textContent = d.error || '';
      input.setAttribute('aria-invalid', String(Boolean(d.error)));
      result.hidden = Boolean(d.error);
      if (d.error) return null;
      d.lamps.forEach(lamp => {
        const cell = document.getElementById(`lamp-${lamp.key}`);
        cell.textContent = lamp.text;
        cell.parentElement.classList.toggle('is-lit', lamp.on);
      });
      const count = d.faults.length;
      document.getElementById('dm1-count').textContent =
        count === 0 ? 'No active faults' : count === 1 ? '1 active fault' : `${count} active faults`;
      document.getElementById('dm1-warning').textContent = d.warning;
      list.replaceChildren(...d.faults.map(faultItem));
      return d;
    }

    function commit() {
      const d = show();
      if (d) { try { history.replaceState(null, '', `?dm1=${d.bytes.map(byte => hex(byte, 2)).join('')}#dm1`); } catch { /* file:// pages */ } }
    }

    form.addEventListener('submit', event => { event.preventDefault(); commit(); });
    input.addEventListener('input', show);
    document.addEventListener('spn-names', show);
    document.getElementById('dm1-examples').addEventListener('click', event => {
      const button = event.target.closest('button[data-dm1]');
      if (button) { input.value = button.dataset.dm1; commit(); }
    });
    const shared = new URLSearchParams(location.search).get('dm1');
    if (shared) input.value = shared.slice(0, input.maxLength).replace(/(..)(?=.)/g, '$1 ').slice(0, input.maxLength);
    show();
  });
})();
