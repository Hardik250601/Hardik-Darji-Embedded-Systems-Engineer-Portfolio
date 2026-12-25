// engine-faults.js - explains an engine fault from its SPN and FMI.
// Load it before j1939-decoder.js, which takes the SPN names from here.
(function () {
  'use strict';

  // name, about: the part or signal. high, low: what a reading outside the normal range
  // means, then the first checks. tip: a check that fits this part for any failure.
  // SPNs were compared with public Cummins and Detroit Diesel fault tables. The checks
  // are common causes, not a maker's repair steps.
  const INJECTOR = {
    about: 'The solenoid that opens this fuel injector. A fault here usually makes the engine run rough.',
    tip: 'Check the injector harness, also under the valve cover. Injector wiring can carry a dangerous voltage while the engine runs.',
  };
  const ENGINE_SPNS = {
    91: { name: 'Accelerator pedal position 1', about: 'How far the driver presses the pedal or hand throttle.', tip: 'Watch the live value while you press the pedal slowly. It must rise without jumps.' },
    94: { name: 'Engine fuel delivery pressure', about: 'Pressure of the fuel that feeds the high-pressure pump.',
      high: ['Fuel pressure before the high-pressure pump is too high.', 'Check the fuel return line for a blockage.', 'Check the pressure regulator.'],
      low: ['The engine does not get enough fuel.', 'Check the fuel level and the fuel filters.', 'Look for air leaks on the suction side.', 'Check the fuel feed pump.'] },
    97: { name: 'Water in fuel indicator', about: 'Sensor in the water separator of the fuel filter.',
      high: ['There is water in the fuel. Water damages the pump and injectors.', 'Drain the water separator.', 'Check the fuel in the tank for water.'] },
    98: { name: 'Engine oil level', about: 'How much oil is in the engine.',
      high: ['There is too much oil in the engine.', 'Check the level with the dipstick on level ground.', 'Check whether fuel or coolant has mixed with the oil.'],
      low: ['There is not enough oil in the engine.', 'Check the level with the dipstick on level ground.', 'Look for oil leaks.'] },
    100: { name: 'Engine oil pressure', about: 'Pressure of the oil that protects the bearings.',
      high: ['Oil pressure is too high.', 'Check that the oil grade is right. Cold, thick oil raises the pressure.', 'Check the pressure relief valve.'],
      low: ['Oil pressure is too low. Running on can destroy the engine.', 'Check the oil level and look for leaks.', 'Check the oil filter and the oil grade.', 'Compare with a mechanical gauge before you blame the sensor.'] },
    101: { name: 'Engine crankcase pressure', about: 'Gas pressure inside the crankcase.',
      high: ['Too much gas gets into the crankcase, or it cannot get out.', 'Check the crankcase breather for a blockage.', 'If the breather is clean, check for worn piston rings or turbocharger seals.'] },
    102: { name: 'Engine intake manifold pressure', about: 'Boost pressure, the air that the turbocharger pushes into the engine.',
      high: ['The turbocharger makes too much boost.', 'Check the turbocharger actuator or wastegate for sticking.'],
      low: ['The engine does not get enough boost, so power is low.', 'Look for loose or cracked hoses between turbocharger and engine.', 'Check the air filter.', 'Check the turbocharger and its actuator.'] },
    103: { name: 'Engine turbocharger 1 speed', about: 'How fast the turbocharger turns.',
      high: ['The turbocharger turns too fast.', 'Look for air leaks after the turbocharger.', 'Check the air filter for a blockage.'],
      low: ['The turbocharger turns too slowly.', 'Look for exhaust leaks before the turbocharger.', 'Check the turbocharger shaft and wheels for damage.'] },
    105: { name: 'Engine intake manifold temperature', about: 'Temperature of the air that goes into the cylinders.',
      high: ['The intake air is too hot.', 'Clean the charge air cooler.', 'Check the cooling fan.', 'Check the EGR system, if the engine has one.'] },
    107: { name: 'Engine air filter differential pressure', about: 'Pressure drop over the air filter. It rises as the filter fills with dust.',
      high: ['The air filter is blocked.', 'Check the filter and replace it if it is dirty.', 'Look for a blocked air intake.'] },
    108: { name: 'Barometric pressure', about: 'Outside air pressure. The engine uses it to adjust to altitude.' },
    110: { name: 'Engine coolant temperature', about: 'How hot the engine coolant is.',
      high: ['The engine is overheating.', 'Let the engine cool before you open the cap, then check the coolant level.', 'Clean the radiator.', 'Check the fan, its belt and the thermostat.', 'Check the water pump.'],
      low: ['The engine stays too cold.', 'Check for a thermostat that is stuck open.'] },
    111: { name: 'Engine coolant level', about: 'How much coolant is in the system.',
      low: ['There is not enough coolant.', 'Let the engine cool before you open the cap, then check the level.', 'Look for leaks at hoses, radiator and water pump.'] },
    157: { name: 'Engine fuel rail pressure', about: 'Pressure in the common rail that feeds the injectors.',
      high: ['Rail pressure is too high.', 'Check the fuel return line for a blockage.', 'Check the pressure control valve.'],
      low: ['Rail pressure is too low, so the engine may lose power or not start.', 'Check the fuel level, the filters and the feed pressure.', 'Look for fuel leaks. Never use your hand: rail fuel can cut through skin.', 'Check the high-pressure pump and its control valve.'] },
    158: { name: 'Keyswitch battery potential', about: 'The voltage a controller sees when the key is on.',
      high: ['The voltage is too high.', 'Measure the charging voltage. Check the alternator regulator.'],
      low: ['The voltage is too low.', 'Check the battery and its terminals.', 'Check the fuse, the key switch and the ground connection.'] },
    168: { name: 'Battery potential', about: 'The supply voltage of the machine.',
      high: ['The supply voltage is too high.', 'Check the alternator regulator.', 'Check whether a charger or jump starter with the wrong voltage was used.'],
      low: ['The supply voltage is too low.', 'Check the battery and its terminals.', 'Check the alternator and its belt.'] },
    171: { name: 'Ambient air temperature', about: 'Outside air temperature.' },
    174: { name: 'Engine fuel temperature', about: 'Temperature of the fuel.',
      high: ['The fuel is too hot.', 'Check the fuel level. A nearly empty tank heats up faster.', 'Check the fuel cooler, if there is one.'] },
    175: { name: 'Engine oil temperature', about: 'Temperature of the engine oil.',
      high: ['The oil is too hot.', 'Check the oil level.', 'Check the coolant temperature and the oil cooler.', 'Reduce the load and see if the temperature drops.'] },
    190: { name: 'Engine speed', about: 'How fast the engine turns, in rpm.',
      high: ['The engine turned too fast.', 'Find out if it happened downhill or in a gear that was too low.', 'If it speeds up by itself, stop using it. Oil or gas may be entering the air intake.'] },
    411: { name: 'Engine EGR differential pressure', about: 'Pressure drop used to measure the recirculated exhaust gas.', tip: 'Check the small sensor pipes for soot.' },
    412: { name: 'Engine EGR temperature', about: 'Temperature of the recirculated exhaust gas.',
      high: ['The recirculated exhaust gas is too hot.', 'Check the EGR cooler and its coolant supply.'] },
    629: { name: 'Controller 1', about: 'The controller itself, usually the engine ECU.', tip: 'Check the supply voltage and ground of the controller before you replace it.' },
    636: { name: 'Engine position sensor', about: 'Crankshaft sensor. The engine needs it for injection timing.', tip: 'Check the sensor gap, and look for metal dust or damage on the tooth wheel.' },
    639: { name: 'J1939 network 1', about: 'The CAN bus between the controllers.', tip: 'With the power off, measure between CAN_H and CAN_L. A bus with both terminators reads about 60 ohm.' },
    641: { name: 'Engine variable geometry turbocharger actuator 1', about: 'The motor that adjusts the turbocharger vanes.', tip: 'Check that the actuator moves freely. Soot can block the vanes.' },
    723: { name: 'Engine speed 2', about: 'Camshaft sensor. The engine compares it with the crankshaft sensor.', tip: 'Check the sensor gap and the tooth wheel. After engine work, check the camshaft timing.' },
    1569: { name: 'Engine protection torque derate', about: 'The engine limits its own power to protect itself. This is a result, not the cause.', tip: 'Read the other active faults first. One of them caused the power limit.' },
    1761: { name: 'Aftertreatment DEF tank level', about: 'How much DEF (AdBlue) is in the tank.',
      low: ['The DEF tank is almost empty. The engine may limit its power.', 'Fill the tank with clean DEF.', 'If the tank is full, check the level sensor.'] },
    2791: { name: 'Engine EGR valve control', about: 'The valve that sends exhaust gas back into the intake.', tip: 'Check the valve for soot, and check that it moves freely.' },
    3031: { name: 'Aftertreatment DEF tank temperature', about: 'Temperature in the DEF (AdBlue) tank. DEF freezes at about -11 °C.',
      high: ['The DEF is too hot.', 'Check the tank heater and its coolant valve.'],
      low: ['The DEF is too cold and may be frozen.', 'Give the tank heater time to work.', 'Check the tank heater.'] },
    3216: { name: 'Aftertreatment inlet NOx', about: 'NOx sensor before the SCR catalyst.', tip: 'Check the sensor, its cable and nearby exhaust joints for leaks.' },
    3226: { name: 'Aftertreatment outlet NOx', about: 'NOx sensor after the SCR catalyst.',
      high: ['Too much NOx leaves the exhaust.', 'Check the DEF level and quality.', 'Look for white DEF crystals at the dosing valve.', 'Check for exhaust leaks.'] },
    3251: { name: 'Aftertreatment DPF differential pressure', about: 'Pressure drop over the diesel particulate filter.',
      high: ['The particulate filter is filling up.', 'Do a regeneration, if the machine allows it.', 'If it comes back soon, check the filter for ash.', 'Check the sensor hoses.'],
      low: ['The pressure drop is too small.', 'Check the sensor hoses for leaks.', 'Check that the filter is fitted and not cracked.'] },
    3361: { name: 'Aftertreatment DEF dosing unit', about: 'The unit that sprays DEF (AdBlue) into the exhaust.', tip: 'Look for white DEF crystals at the valve and its connector.' },
    3362: { name: 'Aftertreatment DEF dosing unit input lines', about: 'The lines that bring DEF (AdBlue) to the dosing unit.', tip: 'Check the lines for kinks, leaks, crystals and ice.' },
    3364: { name: 'Aftertreatment DEF quality', about: 'Sensor that checks the DEF (AdBlue) in the tank.', tip: 'Test the DEF with a refractometer. It must have 32.5 % urea. If it is wrong, drain and refill the tank.' },
    3719: { name: 'Aftertreatment DPF soot load', about: 'How full the diesel particulate filter is with soot.',
      high: ['The filter has too much soot.', 'Do a regeneration, if the machine allows it. Do not wait: a very full filter must be cleaned in a workshop.', 'Long idling fills the filter faster.'] },
    4334: { name: 'Aftertreatment DEF pressure', about: 'Pressure of the DEF (AdBlue) at the dosing unit.',
      high: ['DEF pressure is too high.', 'Check the dosing valve and return line for crystals.'],
      low: ['DEF pressure is too low.', 'Check the DEF level and filter.', 'Look for leaks or ice in the lines.', 'Check the DEF pump.'] },
    4364: { name: 'Aftertreatment SCR conversion efficiency', about: 'How well the SCR catalyst removes NOx.',
      low: ['The catalyst does not remove enough NOx. The engine may limit its power.', 'Check the DEF quality.', 'Look for white DEF crystals at the dosing valve.', 'Check for exhaust leaks, then check both NOx sensors.'] },
    5246: { name: 'Aftertreatment SCR operator inducement', about: 'The engine limits power or speed because an emission fault was not repaired. This is a result, not the cause.', tip: 'Read the other active faults first. Repair the DEF or SCR fault that started this.' },
  };
  for (let cylinder = 1; cylinder <= 6; cylinder++) ENGINE_SPNS[650 + cylinder] = { name: `Engine injector cylinder ${cylinder}`, ...INJECTOR };

  const HIGH = [0, 15, 16];
  const LOW = [1, 17, 18];
  const WIRING = ['Check the connector for water, corrosion and bent pins.', 'Check the cable for rubbed or broken wires.'];
  // What each failure type means for any part, then the first checks.
  const FAILURES = {
    2: ['The signal jumps, drops out or does not fit the other sensors.', ...WIRING, 'Watch the live value while you move the cable.'],
    3: ['The controller sees a voltage that is too high. This is usually wiring or a sensor, not the engine itself.', ...WIRING, 'Look for a short to the supply voltage, or a broken ground wire.', 'Then test the part.'],
    4: ['The controller sees a voltage that is too low. This is usually wiring or a sensor, not the engine itself.', ...WIRING, 'Look for a short to ground, or a missing supply voltage.', 'Then test the part.'],
    5: ['Too little current flows. The circuit is probably open.', ...WIRING, 'Measure the resistance of the part and compare it with the manual.'],
    6: ['Too much current flows. The circuit is probably shorted to ground.', ...WIRING, 'Measure the resistance of the part and compare it with the manual.'],
    7: ['The part does not move or react as the controller asked.', 'Check for dirt, wear or something that blocks the movement.', 'Then check its connector and cable.'],
    8: ['The frequency or pulse width of the signal is wrong.', ...WIRING, 'If it is a speed sensor, check its gap and tooth wheel.'],
    9: ['Messages come too late or not at all.', 'Check that the sending controller has power.', 'Check the CAN wiring and both terminators.'],
    10: ['The value changes faster than is possible.', ...WIRING, 'Watch the live value for jumps.'],
    11: ['The controller found a fault but does not know the cause.', 'Read the other active faults first.', 'Look up the maker’s own code.'],
    12: ['The part or controller reports that it is defective.', 'Check its supply voltage and ground first.', 'Then replace the part as the manual says.'],
    13: ['The part is not calibrated.', 'Do the calibration or learning procedure in the manual.', 'Do this after every replacement of the part.'],
    14: ['The maker gives this code a special meaning.', 'Look it up in the engine maker’s fault list.'],
    19: ['A value that came over the network is marked as wrong.', 'Find the controller that sends it, and read the faults there.', 'Check the CAN wiring.'],
    20: ['The reading slowly moved too high.', 'Compare it with a second gauge.', 'Check the sensor for dirt or ageing.'],
    21: ['The reading slowly moved too low.', 'Compare it with a second gauge.', 'Check the sensor for dirt or ageing.'],
    31: ['The condition that this SPN describes is present.', 'Look it up in the engine maker’s fault list for the exact meaning.'],
  };
  const outside = side => [`The value is ${side} its normal range.`, 'Compare the live value with a second gauge, to see if it is real.', 'If it is not real, check the sensor and its wiring.'];
  const RESERVED = ['This FMI is reserved, so it has no meaning yet.', 'Check that you read the code correctly.'];

  const SERIOUS = 'Most severe level, so act now. If the red stop lamp is on, stop the engine as soon as it is safe.';
  const LEVELS = { 0: SERIOUS, 1: SERIOUS, 15: 'Least severe level. This is an early warning, so check it soon.', 17: 'Least severe level. This is an early warning, so check it soon.',
    16: 'Moderately severe. Check it before you continue to work.', 18: 'Moderately severe. Check it before you continue to work.' };
  const NO_LEVEL = 'This FMI has no severity. Follow the lamps: red means stop as soon as it is safe, amber means check it soon.';

  // Returns { spn, fmi, name, failure, about, meaning, level, checks }, or { error } for the visitor.
  function explain(spnText, fmiText) {
    const spnDigits = String(spnText).trim().replace(/^spn\s*/i, '');
    if (!spnDigits) return { error: 'Enter an SPN, for example 100.' };
    if (!/^\d+$/.test(spnDigits) || Number(spnDigits) > 0x7FFFF) return { error: 'An SPN is a whole number from 0 to 524287.' };
    const fmiDigits = String(fmiText).trim();
    if (!/^\d+$/.test(fmiDigits) || Number(fmiDigits) > 31) return { error: 'An FMI is a whole number from 0 to 31.' };
    const spn = Number(spnDigits), fmi = Number(fmiDigits);
    const part = ENGINE_SPNS[spn] || {};
    const [meaning, ...checks] = HIGH.includes(fmi) ? part.high || outside('above')
      : LOW.includes(fmi) ? part.low || outside('below') : FAILURES[fmi] || RESERVED;
    const name = window.j1939.spnName(spn);
    return {
      spn, fmi, meaning, name,
      failure: window.j1939.fmiName(fmi),
      about: part.about || (spn >= 516096 ? 'The maker defined this SPN. Look it up in the maker’s fault list.'
        : 'This SPN is not in this page’s engine list, so only the FMI is explained. Look the SPN up in the maker’s fault list.'),
      level: LEVELS[fmi] || NO_LEVEL,
      checks: part.tip && FAILURES[fmi] ? [part.tip, ...checks] : part.tip ? [...checks, part.tip] : checks,
    };
  }

  window.engineFaults = { spns: ENGINE_SPNS, explain };

  document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('fault-form');
    if (!form) return;
    const $ = id => document.getElementById(id);
    const spnInput = $('fault-spn');
    const fmiInput = $('fault-fmi');
    $('fault-spns').append(...Object.entries(ENGINE_SPNS).map(([spn, part]) => new Option(`${spn}: ${part.name}`, spn)));
    for (let fmi = 0; fmi < 32; fmi++) fmiInput.append(new Option(`${fmi}: ${window.j1939.fmiName(fmi)}`, fmi));

    function show() {
      const fault = explain(spnInput.value, fmiInput.value);
      $('fault-error').textContent = fault.error || '';
      spnInput.setAttribute('aria-invalid', String(Boolean(fault.error)));
      $('fault-result').hidden = Boolean(fault.error);
      if (fault.error) return null;
      $('fault-title').textContent = fault.name || `SPN ${fault.spn}`;
      $('fault-part').textContent = fault.about;
      $('fault-failure').textContent = `${fault.failure} (FMI ${fault.fmi})`;
      $('fault-meaning').textContent = fault.meaning;
      $('fault-level').textContent = fault.level;
      $('fault-checks').replaceChildren(...fault.checks.map(text => {
        const item = document.createElement('li');
        item.textContent = text;
        return item;
      }));
      return fault;
    }

    function commit() {
      const fault = show();
      if (fault) { try { history.replaceState(null, '', `?spn=${fault.spn}&fmi=${fault.fmi}#fault`); } catch { /* file:// pages */ } }
    }

    form.addEventListener('submit', event => { event.preventDefault(); commit(); });
    spnInput.addEventListener('input', show);
    fmiInput.addEventListener('change', show);
    document.addEventListener('spn-names', show);
    $('fault-examples').addEventListener('click', event => {
      const button = event.target.closest('button[data-spn]');
      if (button) { spnInput.value = button.dataset.spn; fmiInput.value = button.dataset.fmi; commit(); }
    });
    const query = new URLSearchParams(location.search);
    const sharedFmi = Number(query.get('fmi'));
    fmiInput.value = '1';
    if (query.has('spn')) {
      spnInput.value = query.get('spn').slice(0, spnInput.maxLength);
      if (query.has('fmi') && Number.isInteger(sharedFmi) && sharedFmi >= 0 && sharedFmi < 32) fmiInput.value = String(sharedFmi);
    }
    show();
  });
})();
