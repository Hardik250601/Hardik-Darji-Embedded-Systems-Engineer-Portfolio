// trace-page.js - the trace reader on j1939-decoder.html: fault table, timeline,
// message table, CSV, SPN names and signal plots.
(function () {
  'use strict';

  const BUCKETS = 600;  // points kept for each plot, however long the trace is
  const MAX_PLOTS = 6;
  const $ = id => document.getElementById(id);
  const plural = (count, word) => `${count.toLocaleString('en')} ${word}${count === 1 ? '' : 's'}`;
  const seconds = value => `${value.toFixed(3)} s`;
  const named = (number, name) => (name ? `${number}: ${name}` : String(number));
  const hexId = ({ id, extended }) => id.toString(16).toUpperCase().padStart(extended ? 8 : 3, '0');
  const short = value => String(Number(value.toPrecision(6)));

  function make(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }
  function tableRow(cells) {
    const row = make('tr');
    row.append(...cells.map(text => make('td', '', text)));
    return row;
  }

  // Round tick values inside [low, high].
  function ticks(low, high, wanted) {
    const rough = (high - low) / wanted;
    if (!(rough > 0)) return [low];
    const power = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 2, 5, 10].map(n => n * power).find(n => n >= rough);
    const list = [];
    for (let i = Math.ceil(low / step - 1e-9); i * step <= high + step * 1e-9; i++) list.push(Number((i * step).toPrecision(12)));
    return list;
  }
  function timeAxis(start, end) {
    const axis = make('div', 'time-axis');
    axis.setAttribute('aria-hidden', 'true');
    for (const time of ticks(start, end, 6)) {
      const place = end > start ? ((time - start) / (end - start)) * 100 : 0;
      const label = make('span', place < 5 ? 'at-start' : place > 95 ? 'at-end' : '', `${time} s`); // keeps the text inside the page
      label.style.left = `${place}%`;
      axis.append(label);
    }
    return axis;
  }

  document.addEventListener('DOMContentLoaded', () => {
    const inputs = [$('trace-file'), $('signal-trace')]; // the trace reader and the signal plotter share one trace
    if (!inputs[0]) return;
    const signalStatus = $('signal-status'), picker = $('signal-pick');
    let run = 0;          // choosing another file stops the one still being read
    let plotRun = 0;
    let trace = null;     // { file, found }
    let database = null;  // { name, messages, skipped }
    let choices = [];     // signals of the database that occur in the trace
    let plots = [];

    // The signal plotter can show a shorter text than the trace reader.
    function traceStatus(text, signalText = text) {
      $('trace-status').textContent = text;
      $('signal-trace-status').textContent = signalText;
    }

    // ---------- Faults ----------

    const where = fault => (trace.found.manyBuses ? `Bus ${fault.bus}, ` : '') + named(fault.source, window.j1939.addressName(fault.source));
    const spnCell = fault => named(fault.spn, window.j1939.spnName(fault.spn)) + (fault.cm ? ' (older SPN layout, number may be wrong)' : '');
    const fmiCell = fault => named(fault.fmi, window.j1939.fmiName(fault.fmi));
    const countCell = fault => (fault.count === 127 ? 'Not available' : String(fault.count));

    function renderFaults() {
      const { faults, oldFaults, start, end } = trace.found;
      $('trace-result').hidden = !faults.length;
      $('trace-faults').replaceChildren(...faults.map(fault => tableRow([where(fault), spnCell(fault), fmiCell(fault), countCell(fault),
        fault.lamps || 'None', seconds(fault.first), seconds(fault.last), fault.active ? 'Active' : 'Cleared'])));
      $('old-result').hidden = !oldFaults.length;
      $('old-faults').replaceChildren(...oldFaults.map(fault => tableRow([where(fault), spnCell(fault), fmiCell(fault), countCell(fault), seconds(fault.last)])));
      $('trace-csv').hidden = !faults.length && !oldFaults.length;

      const length = end - start || 1;
      const rows = [...faults].sort((a, b) => a.first - b.first).map(fault => {
        const row = make('li');
        const label = make('p', 'timeline-label', `SPN ${named(fault.spn, window.j1939.spnName(fault.spn))}`);
        label.append(make('span', '', `FMI ${fault.fmi}, ${where(fault)}`));
        const track = make('div', 'timeline-track');
        const bars = []; // spans closer than a pixel or so are drawn as one bar
        for (const [from, to] of fault.spans) {
          const last = bars[bars.length - 1];
          if (last && from - last[1] < length / 1000) last[1] = to; else bars.push([from, to]);
        }
        track.setAttribute('role', 'img');
        track.setAttribute('aria-label', bars.length > 20 ? `Active ${bars.length} times, from ${seconds(fault.first)} to ${seconds(fault.last)}`
          : `Active ${bars.map(([from, to]) => `from ${seconds(from)} to ${seconds(to)}`).join(', and ')}`);
        for (const [from, to] of bars) {
          const bar = make('span');
          bar.style.left = `${((from - start) / length) * 100}%`;
          bar.style.width = `${((to - from) / length) * 100}%`;
          bar.title = `${seconds(from)} to ${seconds(to)}`;
          track.append(bar);
        }
        row.append(label, track);
        return row;
      });
      $('timeline').replaceChildren(...rows);
      $('timeline-axis').replaceChildren(timeAxis(start, end));
    }

    // ---------- Messages and bus load ----------

    function renderLoad() {
      const { load, start, end, hasFd } = trace.found;
      const rate = Number($('bit-rate').value);
      const percent = bits => ((bits / rate / (end - start)) * 100).toFixed(1);
      $('bus-load').textContent = hasFd ? 'Bus load is not shown, because this trace has CAN FD messages with a second bit rate.'
        : end <= start ? 'The trace is too short to work out the bus load.'
          : `${load.map(({ bus, low, high }) => `${load.length > 1 ? `Bus ${bus}: ` : 'Average bus load: '}${percent(low)}% to ${percent(high)}%`).join('. ')}. The range is there because the number of stuff bits depends on the data.`
            + (load.some(({ low }) => low / rate / (end - start) > 1) ? ' More than 100% means the bit rate chosen here is too low.' : '');
    }

    function renderMessages() {
      const { ids, load } = trace.found;
      $('message-result').hidden = false;
      const milliseconds = value => `${(value * 1000).toFixed(1)} ms`;
      const manyBuses = load.length > 1;
      $('trace-messages').replaceChildren(...ids.map(row => {
        const d = row.extended ? window.j1939.decode(hexId(row)) : null;
        return tableRow([(manyBuses ? `Bus ${row.bus}, ` : '') + hexId(row), d ? named(d.pgn, d.name) : '11-bit, no PGN',
          d ? named(d.source, window.j1939.addressName(d.source)) : 'Not in the identifier', row.count.toLocaleString('en'),
          row.count > 1 ? milliseconds((row.last - row.first) / (row.count - 1)) : 'Sent once', row.count > 1 ? milliseconds(row.longest) : 'Sent once']);
      }));
      renderLoad();
    }

    // ---------- Opening a trace ----------

    async function open(file) {
      const mine = ++run;
      plotRun++;
      trace = null;
      plots = [];
      ['trace-result', 'old-result', 'message-result', 'trace-csv'].forEach(id => { $(id).hidden = true; });
      $('trace-note').textContent = '';
      listSignals();
      renderPlots();
      traceStatus(`Reading ${file.name}…`);
      try {
        const found = await window.dm1Trace.readTrace(file, part => {
          if (mine !== run) return false;
          traceStatus(`Reading ${file.name}: ${Math.round(part * 100)}%`);
          return true;
        });
        if (!found || mine !== run) return;
        const { faults, oldFaults, dm1Count, dm2Count, messages, incomplete, unreadable } = found;
        if (!messages) { traceStatus(`No CAN messages found in ${file.name}. Choose a trace saved by PCAN-View as a .trc text file.`); return; }
        trace = { file, found };
        const source = `${plural(dm1Count, 'DM1 message')} in ${plural(messages, 'CAN message')}`;
        const activeCount = faults.filter(fault => fault.active).length;
        traceStatus((faults.length
          ? `${file.name}: ${plural(faults.length, 'different fault')}, ${activeCount} still active at the end. Found ${source}.`
          : `${file.name}: no active faults. Found ${source}.`)
          + (dm2Count ? ` ${plural(dm2Count, 'DM2 message')} listed ${plural(oldFaults.length, 'previously active fault')}.` : ''),
        `${file.name}: ${plural(messages, 'CAN message')} over ${(found.end - found.start).toFixed(1)} s.`);
        const notes = [];
        if (incomplete) notes.push(`${plural(incomplete, 'multi-packet fault message')} had missing packets and could not be decoded, so a fault may be missing here.`);
        if (unreadable) notes.push(`${plural(unreadable, 'fault message')} had too few data bytes and could not be decoded.`);
        $('trace-note').textContent = notes.join(' ');
        renderFaults();
        renderMessages();
        listSignals();
      } catch {
        if (mine === run) traceStatus(`Could not read ${file.name}. Close other programs that use it, then choose it again.`);
      }
    }

    async function sampleFile(name) {
      const response = await fetch(name);
      if (!response.ok) throw new Error('missing');
      return new File([await response.text()], name);
    }
    async function openSample() {
      inputs.forEach(input => { input.value = ''; });
      await open(await sampleFile('sample-dm1.trc'));
    }

    inputs.forEach((input, i) => input.addEventListener('change', () => {
      const file = input.files[0];
      if (!file) return;
      inputs[1 - i].value = ''; // it would still show the name of the earlier file
      open(file);
    }));
    $('trace-sample').addEventListener('click', () => openSample().catch(() => { traceStatus('Could not load the sample trace. Check your connection and try again.'); }));
    $('bit-rate').addEventListener('change', () => { if (trace) renderLoad(); });
    $('trace-csv').addEventListener('click', () => {
      // The first character tells Excel that the file is UTF-8.
      const url = URL.createObjectURL(new Blob(['\uFEFF', window.dm1Trace.toCsv(trace.found)], { type: 'text/csv' }));
      const link = make('a');
      link.href = url;
      link.download = `${trace.file.name.replace(/\.trc$/i, '')}-faults.csv`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    $('spn-file').addEventListener('change', async event => {
      const file = event.target.files[0];
      if (!file) return;
      try {
        const count = window.j1939.addSpnNames(window.canDatabase.decodeText(await file.arrayBuffer()));
        $('spn-status').textContent = count ? `${plural(count, 'SPN name')} loaded from ${file.name}. They are used until you close or reload this page.`
          : `No SPN names found in ${file.name}. Each line needs a number and a name, for example: 190,Engine speed`;
        if (count && trace) renderFaults();
      } catch { $('spn-status').textContent = `Could not read ${file.name}. Close other programs that use it, then choose it again.`; }
    });

    // ---------- Signals ----------

    function listSignals() {
      choices = [];
      if (trace && database) {
        const { ids, joined, load } = trace.found;
        for (const row of [...ids, ...joined]) {
          const message = window.canDatabase.find(database, row.id, row.extended);
          if (!message) continue;
          const group = `${message.name} (${load.length > 1 ? `bus ${row.bus}, ` : ''}${hexId(row)})`;
          for (const name of message.signals.keys()) choices.push({ ...row, message, name, group });
        }
        choices.sort((a, b) => a.group.localeCompare(b.group));
      }
      const groups = new Map();
      choices.forEach((choice, index) => {
        if (!groups.has(choice.group)) {
          groups.set(choice.group, make('optgroup'));
          groups.get(choice.group).label = choice.group;
        }
        const option = make('option', '', choice.name);
        option.value = String(index);
        groups.get(choice.group).append(option);
      });
      picker.replaceChildren(...groups.values());
      $('signal-form').hidden = !choices.length;
      if (!database) { signalStatus.textContent = trace ? 'Now choose a .dbc or .sym file.' : ''; return; }
      const skipped = database.skipped ? ` ${plural(database.skipped, 'signal')} in it could not be used.` : '';
      signalStatus.textContent = `${database.name}: ${plural(database.messages.length, 'message')}.${skipped} `
        + (!trace ? 'Now choose a trace file.'
          : choices.length ? `${plural(choices.length, 'signal')} can be plotted from this trace.`
            : 'None of them occur in this trace. Check that the file belongs to this machine and bus.');
    }

    async function openDatabase(file) {
      try {
        const parsed = window.canDatabase.parse(window.canDatabase.decodeText(await file.arrayBuffer()));
        plotRun++;
        plots = [];
        database = parsed.messages.length ? { ...parsed, name: file.name } : null;
        listSignals();
        renderPlots();
        if (!database) signalStatus.textContent = `No messages found in ${file.name}. Choose a .dbc file, or a .sym file from PCAN Symbol Editor.`;
      } catch { signalStatus.textContent = `Could not read ${file.name}. Close other programs that use it, then choose it again.`; }
    }

    // Reads the trace again for the new signals only. Each bucket keeps its lowest and highest value, so no peak is lost.
    async function addPlots(added) {
      if (!trace || !added.length) return;
      const mine = ++plotRun;
      const { file, found: { start, end } } = trace;
      const scale = end > start ? (BUCKETS - 1) / (end - start) : 0;
      const fresh = added.map(choice => ({ ...choice, buckets: new Array(BUCKETS), samples: 0, missing: 0, low: Infinity, high: -Infinity, from: 0, to: 0 }));
      const collect = ({ bus, id, extended, data, time }) => {
        for (const plot of fresh) {
          if (plot.id !== id || plot.bus !== bus || plot.extended !== extended) continue;
          const value = window.canDatabase.read(plot.message, plot.name, data);
          if (value === null) continue;
          if (value === undefined) { plot.missing++; continue; }
          if (!plot.samples++) plot.from = time;
          plot.to = time;
          plot.low = Math.min(plot.low, value);
          plot.high = Math.max(plot.high, value);
          const index = Math.round((time - start) * scale);
          const bucket = plot.buckets[index];
          if (!bucket) plot.buckets[index] = { low: value, lowTime: time, high: value, highTime: time };
          else if (value < bucket.low) Object.assign(bucket, { low: value, lowTime: time });
          else if (value > bucket.high) Object.assign(bucket, { high: value, highTime: time });
        }
      };
      $('signal-add').disabled = true;
      try {
        const done = await window.dm1Trace.readTrace(file, part => {
          if (mine !== plotRun) return false;
          signalStatus.textContent = `Reading the signal: ${Math.round(part * 100)}%`;
          return true;
        }, collect);
        if (!done || mine !== plotRun) return;
        plots.push(...fresh);
        renderPlots();
        const missing = fresh.reduce((sum, plot) => sum + plot.missing, 0);
        signalStatus.textContent = `${fresh.map(plot => plot.name).join(' and ')} plotted.${missing ? ` ${plural(missing, 'value')} marked as error or not available left out.` : ''}`;
      } catch {
        if (mine === plotRun) signalStatus.textContent = `Could not read ${file.name} again. If it changed or moved, choose it again.`;
      } finally { $('signal-add').disabled = false; }
    }

    function plotFigure(plot) {
      const { start, end } = trace.found;
      const points = plot.buckets.flatMap(b => (b.low === b.high ? [[b.lowTime, b.low]]
        : [[b.lowTime, b.low], [b.highTime, b.high]].sort((p, q) => p[0] - q[0])));
      const labels = plot.message.signals.get(plot.name)[0].labels;
      const unit = plot.message.signals.get(plot.name)[0].unit;
      const show = value => `${short(value)}${unit ? ` ${unit}` : ''}${labels && labels.has(value) ? ` (${labels.get(value)})` : ''}`;

      const figure = make('figure', 'signal-plot');
      const caption = make('figcaption');
      const remove = make('button', '', 'Remove');
      remove.type = 'button';
      remove.setAttribute('aria-label', `Remove ${plot.name}`);
      remove.addEventListener('click', () => { plots = plots.filter(other => other !== plot); renderPlots(); $('signal-pick').focus(); });
      caption.append(make('strong', '', plot.name), make('span', '', plot.group), remove);
      figure.append(caption);
      if (!points.length) {
        figure.append(make('p', '', plot.missing ? 'Every value in this trace is marked as error or not available.' : 'The messages in this trace do not hold this signal.'));
        return figure;
      }
      const readout = make('p', 'signal-readout');
      const summary = `Lowest ${show(plot.low)}, highest ${show(plot.high)}, ${plural(plot.samples, 'value')}`;
      readout.textContent = summary;

      const margin = (plot.high - plot.low) * 0.06 || Math.abs(plot.high) * 0.1 || 1;
      const low = plot.low - margin, high = plot.high + margin;
      const x = time => (end > start ? ((time - start) / (end - start)) * 1000 : 0);
      const y = value => 200 - ((value - low) / (high - low)) * 200;
      // A pause much longer than normal is left open. A line across it would show values that were never sent.
      const pause = Math.max(5 * (plot.to - plot.from) / Math.max(plot.samples - 1, 1), 5 * (end - start) / BUCKETS);
      const path = points.map(([time, value], i) => `${i && time - points[i - 1][0] <= pause ? 'L' : 'M'}${x(time).toFixed(1)} ${y(value).toFixed(1)}h0`).join('');

      const area = make('div', 'signal-area');
      const yTicks = ticks(low, high, 3);
      area.innerHTML = '<svg viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden="true"><path class="grid"/><path class="line"/><path class="cursor"/></svg>';
      area.querySelector('.grid').setAttribute('d', yTicks.map(value => `M0 ${y(value).toFixed(1)}H1000`).join(''));
      area.querySelector('.line').setAttribute('d', path);
      const cursor = area.querySelector('.cursor');
      for (const value of yTicks) {
        const label = make('span', '', short(value));
        label.setAttribute('aria-hidden', 'true');
        label.style.top = `${y(value) / 2}%`;
        area.prepend(label); // under the line, so a label never hides a value
      }

      let at = -1;
      function point(index) {
        at = Math.max(0, Math.min(points.length - 1, index));
        const [time, value] = points[at];
        cursor.setAttribute('d', `M${x(time).toFixed(1)} 0V200`);
        readout.textContent = `${seconds(time)}: ${show(value)}`;
        area.setAttribute('aria-valuenow', String(at));
        area.setAttribute('aria-valuetext', readout.textContent);
      }
      function leave() { cursor.removeAttribute('d'); readout.textContent = summary; }
      area.tabIndex = 0;
      area.setAttribute('role', 'slider');
      area.setAttribute('aria-label', `${plot.name} over time. ${summary}. Use the arrow keys to read values.`);
      area.setAttribute('aria-valuemin', '0');
      area.setAttribute('aria-valuemax', String(points.length - 1));
      area.setAttribute('aria-valuenow', '0');
      area.setAttribute('aria-valuetext', summary);
      area.addEventListener('pointermove', event => {
        const box = area.getBoundingClientRect();
        const time = start + ((event.clientX - box.left) / box.width) * (end - start);
        let from = 0, to = points.length - 1; // nearest point, by halving
        while (to - from > 1) { const middle = (from + to) >> 1; if (points[middle][0] < time) from = middle; else to = middle; }
        point(Math.abs(points[from][0] - time) <= Math.abs(points[to][0] - time) ? from : to);
      });
      area.addEventListener('pointerleave', leave);
      area.addEventListener('blur', leave);
      area.addEventListener('keydown', event => {
        const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 20, PageDown: -20 }[event.key];
        if (event.key === 'Home') point(0);
        else if (event.key === 'End') point(points.length - 1);
        else if (step) point(at + step);
        else return;
        event.preventDefault();
      });
      figure.append(readout, area, timeAxis(start, end));
      return figure;
    }

    function renderPlots() {
      $('signal-plots').replaceChildren(...plots.map(plotFigure));
    }

    $('signal-file').addEventListener('change', event => { if (event.target.files[0]) openDatabase(event.target.files[0]); });
    $('signal-form').addEventListener('submit', event => {
      event.preventDefault();
      const choice = choices[Number(picker.value)];
      if (!choice) return;
      if (plots.some(plot => plot.group === choice.group && plot.name === choice.name)) signalStatus.textContent = `${choice.name} is already plotted.`;
      else if (plots.length >= MAX_PLOTS) signalStatus.textContent = `Up to ${MAX_PLOTS} signals can be plotted. Remove one first.`;
      else addPlots([choice]);
    });
    $('signal-sample').addEventListener('click', async () => {
      try {
        const file = await sampleFile('sample-signals.dbc');
        $('signal-file').value = '';
        await openSample();
        await openDatabase(file);
        await addPlots(choices.filter(choice => ['EngineSpeed', 'EngineCoolantTemperature'].includes(choice.name)));
      } catch { signalStatus.textContent = 'Could not load the sample. Check your connection and try again.'; }
    });
  });
})();
